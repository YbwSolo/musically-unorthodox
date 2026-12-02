// MU 2.0 checks. Build target: MUWebCheck.
//   MUWebCheck bridge   the engine's side of the bridge, with no browser: what it accepts, what it refuses,
//                       what it sends and how the host sees a control being moved. Runs anywhere.
//   MUWebCheck web      the real thing: plugin editors with the web interface in the system's own web view
//                       (WebKit, WebView2), opened, resized, hidden, switched and closed. Needs a display.
// Both print PASS/FAIL lines; "web" also writes webcheck.json with what was measured.
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_basics/juce_gui_basics.h>
#if ! JUCE_WINDOWS
 #include <sys/resource.h>
#endif
#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "SyntheticStems.h"

using namespace mu;

static int failures = 0;
static juce::Array<juce::var> report;
static void check (bool ok, const juce::String& name, const juce::String& detail = {})
{
    std::printf ("%s  %s%s\n", ok ? "PASS" : "FAIL", name.toRawUTF8(), detail.isEmpty() ? "" : ("  (" + detail + ")").toRawUTF8());
    std::fflush (stdout);
    if (! ok) ++failures;
    auto* o = new juce::DynamicObject();
    o->setProperty ("name", name); o->setProperty ("ok", ok); o->setProperty ("detail", detail);
    report.add (juce::var (o));
}
static void note (const juce::String& name, const juce::String& detail)
{
    std::printf ("NOTE  %s: %s\n", name.toRawUTF8(), detail.toRawUTF8());
    std::fflush (stdout);
    auto* o = new juce::DynamicObject();
    o->setProperty ("name", name); o->setProperty ("note", true); o->setProperty ("detail", detail);
    report.add (juce::var (o));
}

// A host's song position: playing at 120 BPM.
struct Head : juce::AudioPlayHead
{
    std::atomic<double> seconds { 0.0 };
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo p;
        const double t = seconds.load();
        p.setBpm (120.0); p.setIsPlaying (true); p.setTimeInSeconds (t); p.setTimeInSamples ((juce::int64) (t * 48000.0)); p.setPpqPosition (t * 2.0);
        return p;
    }
};

// What a host sees when a control is moved.
struct Gestures : juce::AudioProcessorListener
{
    int begun = 0, ended = 0, changes = 0;
    void audioProcessorParameterChanged (juce::AudioProcessor*, int, float) override { ++changes; }
    void audioProcessorChanged (juce::AudioProcessor*, const ChangeDetails&) override {}
    void audioProcessorParameterChangeGestureBegin (juce::AudioProcessor*, int) override { ++begun; }
    void audioProcessorParameterChangeGestureEnd (juce::AudioProcessor*, int) override { ++ended; }
};

static juce::var call (std::initializer_list<std::pair<const char*, juce::var>> fields)
{
    auto* o = new juce::DynamicObject();
    for (auto& f : fields) o->setProperty (f.first, f.second);
    return juce::var (o);
}
static juce::var list (std::initializer_list<juce::var> items) { juce::Array<juce::var> a; for (auto& i : items) a.add (i); return a; }
static void pump (int ms) { juce::MessageManager::getInstance()->runDispatchLoopUntil (ms); }

static constexpr double kFs = 48000.0;
static constexpr int kBlock = 512;

static std::unique_ptr<MUProcessor> makeProcessor (Head& head, Role role)
{
    auto p = std::make_unique<MUProcessor>();
    p->setPlayConfigDetails (2, 2, kFs, kBlock);
    p->prepareToPlay (kFs, kBlock);
    p->setPlayHead (&head);
    p->setParam (ids::role, (float) role);
    return p;
}

//====================================================================================== the bridge without a browser
static int bridgeChecks()
{
    juce::ScopedJuceInitialiser_GUI init;
    Head head;
    auto proc = makeProcessor (head, Role::Vocal);
    Gestures host;
    proc->addListener (&host);

    synth::Vocal voice; voice.prepare ((float) kFs);
    juce::AudioBuffer<float> buffer (2, kBlock); juce::MidiBuffer midi;
    auto run = [&] (double seconds)
    {
        for (int n = 0; n < (int) (seconds * kFs / kBlock); ++n)
        {
            for (int i = 0; i < kBlock; ++i) { const float s = voice.next() * 0.4f; buffer.setSample (0, i, s); buffer.setSample (1, i, s); }
            head.seconds = head.seconds.load() + (double) kBlock / kFs;
            proc->processBlock (buffer, midi);
            if (n % 8 == 0) pump (1);
        }
    };

    std::vector<std::pair<juce::Identifier, juce::var>> events;
    auto count = [&] (const juce::Identifier& id) { int n = 0; for (auto& e : events) if (e.first == id) ++n; return n; };
    auto last = [&] (const juce::Identifier& id) { for (auto it = events.rbegin(); it != events.rend(); ++it) if (it->first == id) return it->second; return juce::var(); };
    {
        mu2::Bridge bridge (*proc, [&] (const juce::Identifier& id, const juce::var& v) { events.emplace_back (id, v); });

        check (! bridge.handle (call ({ { "op", "subscribe" }, { "ids", list ({ "outputGain" }) } })) && count (mu2::ev::error) == 1, "Nothing is accepted before the page has said hello");
        bridge.tick (1.0);
        check (count (mu2::ev::frame) == 0, "Nothing is sent before the page has said hello");

        const bool helloAccepted = bridge.handle (call ({ { "op", "hello" }, { "proto", 1 } }));
        check (helloAccepted && (int) last (mu2::ev::hello)["proto"] == mu2::kProtocol
               && (int) last (mu2::ev::hello)["curvePoints"] == mu2::Bridge::kCurvePoints, "Hello is answered with the protocol and what this build offers",
               juce::JSON::toString (last (mu2::ev::hello), true).substring (0, 150));

        // ---- parameters
        check (! bridge.handle (call ({ { "op", "subscribe" }, { "ids", list ({ "outputGain", "noSuchThing", ids::eqBandGain (1) }) } }))
               && last (mu2::ev::params)["unknown"].size() == 1 && last (mu2::ev::params)["meta"].hasProperty ("outputGain") && bridge.subscribedCount() == 2,
               "Subscribing describes the parameters that exist and names the ones that do not");
        const auto meta = last (mu2::ev::params)["meta"]["outputGain"];
        check ((double) meta["min"] == -24.0 && (double) meta["max"] == 24.0 && meta["kind"].toString() == "float", "A parameter's range and kind are described", juce::JSON::toString (meta, true));

        host = {};
        bridge.handle (call ({ { "op", "begin" }, { "id", "outputGain" } }));
        bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "n", 0.25 } }));
        bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "n", 0.75 } }));
        const bool heldOpen = host.begun == 1 && host.ended == 0;
        bridge.handle (call ({ { "op", "end" }, { "id", "outputGain" } }));
        check (heldOpen && host.begun == 1 && host.ended == 1 && host.changes >= 2 && std::abs (proc->getParam (ids::outputGain) - 12.0f) < 0.01f,
               "A dragged control is one gesture to the host: begin, the changes, end", "begun " + juce::String (host.begun) + ", ended " + juce::String (host.ended) + ", changes " + juce::String (host.changes) + ", output " + juce::String (proc->getParam (ids::outputGain), 2) + " dB");

        host = {};
        bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "v", -6.0 } }));
        check (host.begun == 1 && host.ended == 1 && std::abs (proc->getParam (ids::outputGain) + 6.0f) < 0.01f, "A change with no press around it is a complete gesture of its own");

        bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "v", 999.0 } }));
        const float high = proc->getParam (ids::outputGain);
        bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "n", -3.0 } }));
        check (std::abs (high - 24.0f) < 0.01f && std::abs (proc->getParam (ids::outputGain) + 24.0f) < 0.01f, "Values outside a parameter's range are held to the range");

        const float before = proc->getParam (ids::outputGain);
        const int refusedBefore = bridge.refusedCalls();
        const bool r1 = bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "n", std::numeric_limits<double>::quiet_NaN() } }));
        const bool r2 = bridge.handle (call ({ { "op", "set" }, { "id", "outputGain" }, { "n", "loud" } }));
        const bool r3 = bridge.handle (call ({ { "op", "set" }, { "id", ids::compThreshold }, { "n", 0.5 } }));       // exists, but was never subscribed
        const bool r4 = bridge.handle (call ({ { "op", "launchMissiles" } }));
        const bool r5 = bridge.handle (juce::var ("not an object"));
        const bool r6 = bridge.handle (call ({ { "op", "option" }, { "key", "everything" }, { "value", 1 } }));
        juce::Array<juce::var> tooMany; for (int i = 0; i < 600; ++i) tooMany.add ("outputGain");
        const bool r7 = bridge.handle (call ({ { "op", "subscribe" }, { "ids", tooMany } }));
        check (! (r1 || r2 || r3 || r4 || r5 || r6 || r7) && bridge.refusedCalls() == refusedBefore + 7 && std::abs (proc->getParam (ids::outputGain) - before) < 1.0e-6f,
               "Malformed, unknown and oversized calls are refused and change nothing", juce::String (bridge.refusedCalls() - refusedBefore) + " refused");

        // ---- a control left held must never stay held as far as the host knows
        host = {};
        bridge.handle (call ({ { "op", "begin" }, { "id", "outputGain" } }));
        bridge.setPaused (true);
        const bool closedByHide = host.begun == 1 && host.ended == 1 && bridge.openGestures() == 0;
        bridge.setPaused (false);
        bridge.handle (call ({ { "op", "begin" }, { "id", "outputGain" } }));
        bridge.handle (call ({ { "op", "hello" }, { "proto", 1 } }));          // the page reloaded while holding it
        check (closedByHide && host.begun == 2 && host.ended == 2, "A control still held when the window is hidden or the page reloads is let go for the host");

        // ---- what is sent, and how often
        proc->setParam (ids::outputGain, 0.0f);
        run (1.5);
        events.clear();
        for (int i = 0; i < 120; ++i) bridge.tick (1.0 / 60.0);                // two seconds of the editor's timer
        const int frames = count (mu2::ev::frame), specs = count (mu2::ev::spec);
        check (frames >= 58 && frames <= 62 && specs >= 28 && specs <= 32, "Frames go out thirty times a second and the spectrum fifteen", juce::String (frames) + " frames and " + juce::String (specs) + " spectra in two seconds");
        const auto f = last (mu2::ev::frame);
        check ((bool) f["play"] && std::abs ((double) f["bpm"] - 120.0) < 0.01 && (bool) f["bpmKnown"] && ! f["beats"].isVoid() && (double) f["pk"][0] > -40.0 && (bool) f["sound"],
               "A frame carries the transport, the tempo, the beat position and real levels", juce::JSON::toString (f, true).substring (0, 220));
        check (last (mu2::ev::spec)["pre"].size() == mu2::Bridge::kSpecPoints && last (mu2::ev::spec)["post"].size() == mu2::Bridge::kSpecPoints, "The spectrum has one value for each point of the display grid");
        check (last (mu2::ev::state)["role"].toString() == "vocal" && (int) last (mu2::ev::state)["instances"] == 1, "The slow state names the role and the session", juce::JSON::toString (last (mu2::ev::state), true).substring (0, 200));

        // ---- the EQ: sent when it changes, and the curve is the engine's own
        const int eqBefore = count (mu2::ev::eq);
        for (int i = 0; i < 60; ++i) bridge.tick (1.0 / 60.0);
        const bool quietWhenStill = count (mu2::ev::eq) == eqBefore && eqBefore == 1;
        proc->setParam (ids::eqEnabled, 1.0f);
        proc->setParam (ids::eqBandEnabled (1), 1.0f); proc->setParam (ids::eqBandFreq (1), 300.0f); proc->setParam (ids::eqBandGain (1), -6.0f); proc->setParam (ids::eqBandQ (1), 2.0f);
        proc->setParam (ids::eqBandEnabled (5), 1.0f); proc->setParam (ids::eqBandFreq (5), 4000.0f); proc->setParam (ids::eqBandGain (5), 4.5f);
        pump (30);
        for (int i = 0; i < 6; ++i) bridge.tick (1.0 / 60.0);
        check (quietWhenStill && count (mu2::ev::eq) == eqBefore + 1, "The EQ is sent once, and again only when it changes", juce::String (count (mu2::ev::eq)) + " sent");
        const auto eq = last (mu2::ev::eq);
        float worst = 0.0f, deepest = 0.0f;
        for (int i = 0; i < mu2::Bridge::kCurvePoints; ++i)
        {
            const float sent = (float) (double) eq["curve"][i];
            worst = juce::jmax (worst, std::abs (sent - proc->eqResponseDbAt (mu2::Bridge::curveHz (i))));
            deepest = juce::jmin (deepest, sent);
        }
        check (worst < 0.02f && deepest < -5.0f && eq["bands"].size() == kNumEQBands && (bool) eq["bands"][1]["on"], "The curve sent to the page is the response the engine applies",
               "largest difference " + juce::String (worst, 4) + " dB over " + juce::String (mu2::Bridge::kCurvePoints) + " points; deepest point " + juce::String (deepest, 2) + " dB");

        // ---- a change made by the engine (automation, a preset, an assistant) reaches the page
        events.clear();
        proc->setParam (ids::eqBandGain (1), 3.0f);
        pump (30);
        bridge.tick (1.0 / 60.0);
        const auto changed = last (mu2::ev::params)["values"];
        check (changed.hasProperty (ids::eqBandGain (1)) && std::abs ((double) changed[juce::Identifier (ids::eqBandGain (1))][0] - 3.0) < 0.01, "A change made on the engine's side is sent to the page", juce::JSON::toString (changed, true));

        // ---- hidden: silence
        bridge.setPaused (true);
        events.clear();
        for (int i = 0; i < 120; ++i) bridge.tick (1.0 / 60.0);
        check (events.empty(), "A hidden window is sent nothing");
        bridge.setPaused (false);
        for (int i = 0; i < 6; ++i) bridge.tick (1.0 / 60.0);
        check (count (mu2::ev::eq) == 1 && count (mu2::ev::state) == 1 && count (mu2::ev::frame) >= 1, "When it is shown again it is brought up to date at once");

        // ---- time the engine's side: how long building and sending one second of messages takes
        const double t0 = juce::Time::getMillisecondCounterHiRes();
        for (int i = 0; i < 6000; ++i) bridge.tick (1.0 / 60.0);               // 100 seconds of ticks
        const double perSecond = (juce::Time::getMillisecondCounterHiRes() - t0) / 100.0;
        size_t bytes = 0; int n = 0;
        for (auto& e : events) if (e.first == mu2::ev::frame && n++ < 30) bytes += juce::JSON::toString (e.second, true).getNumBytesAsUTF8();
        check (perSecond < 20.0, "Building a second's worth of messages takes a small part of that second", juce::String (perSecond, 2) + " ms of the message thread per second, without the web view's own cost; a frame is about " + juce::String ((int) (bytes / 30)) + " bytes");

        // ---- the page falling behind: fewer frames until it has caught up
        const double nowMs = (double) juce::Time::getMillisecondCounter();
        bridge.handle (call ({ { "op", "stats" }, { "data", call ({ { "lastFrameT", nowMs - 2000.0 } }) } }));
        const int slowed = bridge.currentFrameHz();
        bridge.handle (call ({ { "op", "stats" }, { "data", call ({ { "lastFrameT", nowMs - 20.0 } }) } }));
        check (slowed == 15 && bridge.currentFrameHz() == 30, "A page two seconds behind is sent half as many frames, and the full rate again once it has caught up");

        // ---- updates: the page can ask for a check or an install and nothing else, and is told where things stand
        check (bridge.buildState()["update"].hasProperty ("phase") && ! bridge.handle (call ({ { "op", "update" }, { "action", "format the disk" } })),
               "The page is told the update state, and only a check or an install can be asked for");

        // ---- commands through the bridge: a plan, an audition, keeping it, and undo, each answered with where things stand
        {
            const float before = proc->getParam (ids::compRatio);
            auto cmd = [] (const char* name, std::initializer_list<std::pair<const char*, juce::var>> settings)
            {
                auto* o = new juce::DynamicObject(); o->setProperty ("do", name);
                for (auto& s : settings) o->setProperty (s.first, s.second);
                return juce::var (o);
            };
            bridge.handle (call ({ { "op", "command" }, { "action", "plan" }, { "ref", 11 }, { "commands", juce::var (juce::Array<juce::var> { cmd ("comp.set", { { "ratio", 6.0 } }) }) } }));
            const auto plan = last (mu2::ev::command);
            const int token = (int) plan["token"];
            const bool planned = (bool) plan["ok"] && (int) plan["ref"] == 11 && token > 0 && plan["summary"].size() == 1 && std::abs (proc->getParam (ids::compRatio) - before) < 1.0e-4f;
            bridge.handle (call ({ { "op", "command" }, { "action", "apply" }, { "token", token } }));
            const bool applied = std::abs (proc->getParam (ids::compRatio) - 6.0f) < 0.01f && (bool) last (mu2::ev::command)["canUndo"];
            bridge.handle (call ({ { "op", "command" }, { "action", "undo" } }));
            const bool undone = std::abs (proc->getParam (ids::compRatio) - before) < 0.01f && (bool) last (mu2::ev::command)["canRedo"];
            bridge.handle (call ({ { "op", "command" }, { "action", "plan" }, { "commands", juce::var (juce::Array<juce::var> { cmd ("comp.set", { { "ratio", 900.0 } }) }) } }));
            const bool refusedBad = ! (bool) last (mu2::ev::command)["ok"] && last (mu2::ev::command)["error"].toString().contains ("between");
            bridge.handle (call ({ { "op", "command" }, { "action", "list" } }));
            const bool listed = last (mu2::ev::command)["commands"].size() >= 10;
            check (planned && applied && undone && refusedBad && listed && ! bridge.handle (call ({ { "op", "command" }, { "action", "run" } })),
                   "Commands travel the bridge: planned without changing anything, kept, undone, and a bad value refused with the reason", plan["summary"][0].toString());
        }

        // ---- build 11: pages, presets, MU-01, the practice booth
        {
            // only what the page being shown draws is sent
            events.clear();
            const bool viewed = bridge.handle (call ({ { "op", "view" }, { "page", "dynamics" } }));
            run (0.6);
            for (int i = 0; i < 30; ++i) { bridge.tick (1.0 / 30.0); }
            const int dyns = count (mu2::ev::dyn), specsOnDyn = count (mu2::ev::spec);
            const auto d = last (mu2::ev::dyn);
            int mostPoints = 0;
            for (auto& e : events) if (e.first == mu2::ev::dyn) mostPoints = juce::jmax (mostPoints, e.second["lv"].size());
            check (viewed && dyns >= 28 && specsOnDyn <= 6 && mostPoints >= 100 && d.hasProperty ("comp") && d.hasProperty ("gate") && ! bridge.handle (call ({ { "op", "view" }, { "page", "the moon" } })),
                   "The Dynamics page is sent the compressor's scope thirty times a second, and the spectrum only as often as the console's little screen needs", juce::String (dyns) + " scope messages, " + juce::String (specsOnDyn) + " spectra; the first carried " + juce::String (mostPoints) + " points to fill the scope");
            bridge.handle (call ({ { "op", "view" }, { "page", "overview" } }));

            // presets: listed from the plugin, loaded as one step of undo, saved to a file of your own
            const auto folder = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("mu-webcheck-presets-" + juce::String (juce::Random::getSystemRandom().nextInt (100000)));
            UserPresets::setFolderForTesting (folder);
            bridge.handle (call ({ { "op", "presets" }, { "action", "list" }, { "ref", 21 } }));
            const auto listing = last (mu2::ev::presets)["list"];
            const float ratioBefore = proc->getParam (ids::compRatio), thrBefore = proc->getParam (ids::compThreshold);
            bridge.handle (call ({ { "op", "presets" }, { "action", "apply" }, { "kind", "chain" }, { "index", 1 } }));
            const auto applied = last (mu2::ev::presets);
            const bool loaded = applied["list"]["loaded"].toString() == listing["chains"][1]["name"].toString() && proc->commands.canUndo();
            const auto presetState = bridge.buildState();
            bridge.handle (call ({ { "op", "presets" }, { "action", "save" }, { "scope", "chain" }, { "name", "Web check" } }));
            const bool saved = (bool) last (mu2::ev::presets)["ok"] && last (mu2::ev::presets)["list"]["mine"].size() == 1;
            bridge.handle (call ({ { "op", "presets" }, { "action", "save" }, { "scope", "chain" }, { "name", "Web check" } }));
            const bool refusedTwice = ! (bool) last (mu2::ev::presets)["ok"];
            bridge.handle (call ({ { "op", "presets" }, { "action", "delete" }, { "scope", "chain" }, { "name", "Web check" } }));
            const bool deleted = last (mu2::ev::presets)["list"]["mine"].size() == 0;
            bridge.handle (call ({ { "op", "command" }, { "action", "undo" } }));
            const bool undone = std::abs (proc->getParam (ids::compRatio) - ratioBefore) < 0.01f && std::abs (proc->getParam (ids::compThreshold) - thrBefore) < 0.01f;
            folder.deleteRecursively();
            check (listing["chains"].size() >= 10 && listing["tools"].size() >= 9 && listing["sounds"].size() >= 3 && loaded && (bool) presetState["canUndo"] && saved && refusedTwice && deleted && undone
                   && ! bridge.handle (call ({ { "op", "presets" }, { "action", "apply" }, { "kind", "chain" }, { "index", 9999 } })),
                   "Presets travel the bridge: every kind is listed, loading is one step of undo, a preset of your own is saved, not overwritten by accident, and deleted",
                   juce::String (listing["chains"].size()) + " chains, " + juce::String (listing["sounds"].size()) + " sounds, " + juce::String (listing["tools"].size()) + " tools; loaded \"" + applied["list"]["loaded"].toString() + "\": " + applied["text"].toString().substring (0, 60));

            // an action is a step of undo too, and says what it did
            run (1.0);
            bridge.handle (call ({ { "op", "action" }, { "name", "comp.auto" } }));
            const auto said = last (mu2::ev::note)["text"].toString();
            check (said.isNotEmpty() && ! bridge.handle (call ({ { "op", "action" }, { "name", "format.disk" } })), "An action (Auto set) says what it did, and only listed actions exist", said);
            if (proc->commands.canUndo()) proc->commands.undo();

            // MU-01: a sentence in, the conversation out, the offer kept or put back from the page
            events.clear();
            const auto before = proc->commands.capture();
            bridge.handle (call ({ { "op", "assistant" }, { "action", "say" }, { "text", "make it brighter and a bit less compressed" } }));
            const auto talk = last (mu2::ev::assistant);
            const bool offered = (int) talk["offer"] != 0 && talk["turns"].size() == 2 && talk["turns"][1]["lines"].size() >= 1 && proc->commands.capture() != before;
            bridge.handle (call ({ { "op", "assistant" }, { "action", "compare" }, { "on", false } }));
            const bool compared = proc->commands.capture() == before && ! (bool) last (mu2::ev::assistant)["hearing"];
            bridge.handle (call ({ { "op", "assistant" }, { "action", "putBack" } }));
            const bool back = proc->commands.capture() == before && (int) last (mu2::ev::assistant)["offer"] == 0 && (int) last (mu2::ev::assistant)["turns"][1]["state"] == 3;
            bridge.handle (call ({ { "op", "assistant" }, { "action", "clear" } }));
            check (offered && compared && back && last (mu2::ev::assistant)["turns"].size() == 0 && ! bridge.handle (call ({ { "op", "assistant" }, { "action", "obey" } })),
                   "MU-01's conversation travels the bridge: a sentence becomes an offer that is heard, compared, and put back from the page", talk["turns"][1]["text"].toString().substring (0, 80));

            // the practice booth: its own settings, a picture from its own tools, nothing of the mix touched
            const auto mixBefore = proc->commands.capture();
            const bool closedRefused = ! bridge.handle (call ({ { "op", "practice" }, { "action", "play" }, { "on", true } }));
            bridge.handle (call ({ { "op", "practice" }, { "action", "open" } }));
            bridge.handle (call ({ { "op", "practice" }, { "action", "example" }, { "name", "drums" } }));
            bridge.handle (call ({ { "op", "practice" }, { "action", "set" }, { "ref", 31 }, { "tool", 1 }, { "threshold", -28.0 }, { "ratio", 8.0 }, { "attack", 0.5 }, { "ratio2", "ignored" } }));
            const auto pr = last (mu2::ev::practice);
            const bool pictured = (bool) pr["armed"] && (int) pr["ref"] == 31 && pr["picture"]["before"].size() >= 400 && pr["picture"]["after"].size() == pr["picture"]["before"].size()
                                  && (double) pr["picture"]["maxReduction"] > 6.0 && std::abs ((double) pr["settings"]["ratio"] - 8.0) < 0.01;
            bridge.handle (call ({ { "op", "practice" }, { "action", "set" }, { "threshold", -9999.0 }, { "ratio", 1.0e9 } }));
            const bool held = (double) last (mu2::ev::practice)["settings"]["threshold"] >= -60.0 && (double) last (mu2::ev::practice)["settings"]["ratio"] <= 20.0;
            bridge.handle (call ({ { "op", "practice" }, { "action", "play" }, { "on", true } }));
            bridge.handle (call ({ { "op", "view" }, { "page", "learn" } }));
            run (0.5);
            const bool playing = proc->getBooth().isPlaying();
            bridge.handle (call ({ { "op", "view" }, { "page", "eq" } }));
            const bool stoppedOnLeaving = ! proc->getBooth().isPlaying();
            bridge.handle (call ({ { "op", "practice" }, { "action", "close" } }));
            run (0.2);
            check (closedRefused && pictured && held && playing && stoppedOnLeaving && ! proc->getBooth().isArmed() && proc->commands.capture() == mixBefore,
                   "The practice booth travels the bridge: its picture comes from its own compressor, wild values are held to its ranges, its sound stops when the page is left, and the mix's settings never move",
                   "max reduction " + pr["picture"]["maxReduction"].toString() + " dB over " + juce::String (pr["picture"]["before"].size()) + " points");
            bridge.handle (call ({ { "op", "view" }, { "page", "overview" } }));

            // which sound engine, and the language model's state, are in the slow state; the engine can be switched and switched back
            const int engineWas = proc->getEngineVersion();
            bridge.handle (call ({ { "op", "engine" }, { "value", 1 } }));
            const bool legacy = proc->getEngineVersion() == 1 && (int) bridge.buildState()["engine"] == 1;
            bridge.handle (call ({ { "op", "engine" }, { "value", 99 } }));
            const bool newest = proc->getEngineVersion() == kEngineNewest;
            proc->setEngineVersion (engineWas);
            check (legacy && newest && bridge.buildState()["tutor"].hasProperty ("setup") && ! bridge.handle (call ({ { "op", "tutor" }, { "action", "explode" } })),
                   "The sound engine of a song can be switched from the page and back; anything above the newest is the newest");
        }

        // ---- measured, not judged: what each page costs to feed, and what an instance costs in memory
        {
            juce::StringArray rows;
            for (auto* name : { "overview", "dynamics", "fx", "presets", "learn" })
            {
                bridge.handle (call ({ { "op", "view" }, { "page", name } }));
                run (0.3);
                for (int i = 0; i < 10; ++i) bridge.tick (1.0 / 30.0);
                events.clear();
                for (int i = 0; i < 90; ++i) { if (i % 3 == 0) run ((double) kBlock / kFs); bridge.tick (1.0 / 30.0); }
                juce::int64 bytes = 0;
                for (auto& e : events) bytes += juce::JSON::toString (e.second, true).length() + 24;
                rows.add (juce::String (name) + ": " + juce::String ((int) events.size() / 3) + " messages and " + juce::String ((double) bytes / 3000.0, 1) + " kB a second");
            }
            bridge.handle (call ({ { "op", "view" }, { "page", "overview" } }));
            note ("What each page is sent, per second (robot on)", rows.joinIntoString ("; "));

           #if ! JUCE_WINDOWS
            auto peakMb = []
            {
                struct rusage u {}; getrusage (RUSAGE_SELF, &u);
               #if JUCE_MAC
                return (double) u.ru_maxrss / (1024.0 * 1024.0);
               #else
                return (double) u.ru_maxrss / 1024.0;
               #endif
            };
            const double before = peakMb();
            std::vector<std::unique_ptr<MUProcessor>> more;
            Head quiet;
            for (int i = 0; i < 8; ++i) more.push_back (makeProcessor (quiet, Role::Vocal));
            const double eight = peakMb();
            more[0]->getBooth().arm(); more[0]->getBooth().loadExample ("drums");
            const double booth = peakMb();
            note ("Memory", "eight more instances (no window open) raised this program's peak memory by " + juce::String (eight - before, 1) + " MB, about " + juce::String ((eight - before) / 8.0, 1)
                                + " MB each; opening one practice booth added " + juce::String (booth - eight, 1) + " MB, given back when the lesson closes");
            more.clear();
           #endif
        }

        // ---- the size switch
        int asked = -1;
        bridge.onSizeRequested = [&asked] (int s) { asked = s; };
        bridge.handle (call ({ { "op", "size" }, { "value", 7 } }));
        check (asked == 2 && ! bridge.handle (call ({ { "op", "size" }, { "value", "huge" } })), "A size request is held to the three sizes, and nonsense is refused");

        // ---- build 15 and 16: the session and the mastering assistant
        {
            events.clear();
            const bool listed = bridge.handle (call ({ { "op", "session" }, { "action", "list" } }));
            const auto ses = last (mu2::ev::session);
            const bool hasMe = ses["tracks"].isArray() && ses["tracks"].size() >= 1 && (bool) ses["tracks"][0]["me"] && ses["tracks"][0]["name"].toString().isNotEmpty();
            events.clear();
            bridge.handle (call ({ { "op", "session" }, { "action", "balance" } }));
            const auto alone = last (mu2::ev::note)["text"].toString();
            check (listed && hasMe && alone.contains ("at least two") && ! bridge.handle (call ({ { "op", "session" }, { "action", "explode" } })),
                   "Session: the page is told every track with the plugin on it; balancing with one track says what it needs; an unknown request is refused", alone.substring (0, 90));

            events.clear();
            bridge.handle (call ({ { "op", "mastering" }, { "action", "start" } }));
            const auto notMaster = last (mu2::ev::note)["text"].toString();
            const bool refusedOnTrack = ! (bool) last (mu2::ev::mastering)["master"] && (int) last (mu2::ev::mastering)["stage"] == 0 && notMaster.containsIgnoreCase ("Stereo Out");
            const float roleWas = proc->getParam (ids::role);
            bridge.handle (call ({ { "op", "mastering" }, { "action", "beMaster" } }));
            const bool isMaster = (bool) last (mu2::ev::mastering)["master"] && proc->isMasterInstance();
            bridge.handle (call ({ { "op", "mastering" }, { "action", "start" } }));
            const bool listening = (int) last (mu2::ev::mastering)["stage"] == 1 && (double) last (mu2::ev::mastering)["need"] == (double) MUProcessor::kMasterMinSeconds;
            bridge.handle (call ({ { "op", "mastering" }, { "action", "finish" } }));
            const auto tooSoon = last (mu2::ev::note)["text"].toString();
            bridge.handle (call ({ { "op", "mastering" }, { "action", "cancel" } }));
            const bool stopped = (int) last (mu2::ev::mastering)["stage"] == 0;
            proc->setParam (ids::role, roleWas);
            check (refusedOnTrack && isMaster && listening && tooSoon.isNotEmpty() && stopped && ! bridge.handle (call ({ { "op", "mastering" }, { "action", "explode" } })),
                   "Mastering assistant: refused on a track with the reason, starts once the plugin is the master, will not decide before it has heard enough, and stops when told", tooSoon.substring (0, 90));
        }

        // ---- build 20: Smart Stutter
        {
            events.clear();
            const bool asked = bridge.handle (call ({ { "op", "stutter" }, { "action", "status" } })) && ! (bool) last (mu2::ev::stutter)["have"] && (double) last (mu2::ev::stutter)["max"] == Stutter::kMaxCaptureSeconds;
            bridge.handle (call ({ { "op", "stutter" }, { "action", "capture" } }));
            const bool listening = (bool) last (mu2::ev::stutter)["capturing"] && last (mu2::ev::note)["text"].toString().contains ("Listening");
            run (2.0);
            bridge.tick (0.25);
            const bool counting = (double) last (mu2::ev::stutter)["seconds"] > 1.5;
            bridge.handle (call ({ { "op", "stutter" }, { "action", "stop" } }));
            run (0.1);
            proc->stutterTick();
            events.clear();
            bridge.tick (0.25);
            const auto told = last (mu2::ev::note)["text"].toString();
            const auto got = last (mu2::ev::stutter);
            const bool phrase = (bool) got["have"] && (bool) got["slice"] && (bool) got["placed"] && got["wave"].size() == 160 && got["found"].size() >= 1 && (bool) got["settings"]["on"] && (double) got["runSeconds"] > 0.1;
            bridge.handle (call ({ { "op", "stutter" }, { "action", "set" }, { "repeats", 6 }, { "spread", 1.0 }, { "step", 0.5 }, { "reverse", true } }));
            const auto set = last (mu2::ev::stutter)["settings"];
            const bool changed = (int) set["repeats"] == 6 && (double) set["spread"] == 1.0 && (double) set["step"] == 0.5 && (bool) set["reverse"] && std::abs ((double) last (mu2::ev::stutter)["runSeconds"] - 1.5) < 0.01;
            bridge.handle (call ({ { "op", "stutter" }, { "action", "slice" }, { "start", 0.4 }, { "length", 0.25 } }));
            const bool byHand = std::abs ((double) last (mu2::ev::stutter)["chosen"]["start"] - 0.4) < 0.002 && std::abs ((double) last (mu2::ev::stutter)["chosen"]["length"] - 0.25) < 0.002;
            const bool heard = bridge.handle (call ({ { "op", "stutter" }, { "action", "audition" } }));
            bridge.handle (call ({ { "op", "stutter" }, { "action", "clear" } }));
            const bool gone = ! (bool) last (mu2::ev::stutter)["have"] && ! (bool) last (mu2::ev::stutter)["slice"];
            check (asked && listening && counting && phrase && changed && byHand && heard && gone && ! bridge.handle (call ({ { "op", "stutter" }, { "action", "explode" } })),
                   "Smart Stutter: the page starts a capture and follows it, is told what was found, changes the run, marks the sound by hand, plays it and removes it; an unknown request is refused",
                   told.substring (0, 110));
        }

        // ---- build 17: A/B, and help text with every parameter
        {
            const float thr = proc->getParam (ids::compThreshold);
            const bool a1 = bridge.handle (call ({ { "op", "ab" } })) && proc->getABSlot() == 1;
            proc->setParam (ids::compThreshold, thr - 7.0f);
            bridge.handle (call ({ { "op", "ab" } }));
            const bool backOnA = proc->getABSlot() == 0 && std::abs (proc->getParam (ids::compThreshold) - thr) < 0.01f;
            bridge.handle (call ({ { "op", "ab" } }));
            const bool bKept = proc->getABSlot() == 1 && std::abs (proc->getParam (ids::compThreshold) - (thr - 7.0f)) < 0.01f;
            bridge.handle (call ({ { "op", "ab" } }));
            events.clear();
            bridge.handle (call ({ { "op", "subscribe" }, { "ids", juce::Array<juce::var> { "compThreshold", "eqB2Freq" } } }));
            const auto metas = last (mu2::ev::params)["meta"];
            const bool helped = metas["compThreshold"]["help"].toString().length() > 20 && metas["eqB2Freq"]["help"].toString().length() > 20;
            check (a1 && backOnA && bKept && helped, "A/B keeps two full sets of settings and flips between them; every parameter is described with its plain-language help",
                   metas["compThreshold"]["help"].toString().substring (0, 80));
        }

        // ---- build 19: the course library
        {
            events.clear();
            bridge.handle (call ({ { "op", "course" } }));
            const auto tracks = last (mu2::ev::course)["tracks"];
            int lessons = 0, steps = 0, empty = 0;
            for (int t = 0; t < tracks.size(); ++t)
                for (int l = 0; l < tracks[t]["lessons"].size(); ++l)
                {
                    ++lessons;
                    const auto st = tracks[t]["lessons"][l]["steps"];
                    for (int k = 0; k < st.size(); ++k) { ++steps; if (st[k]["text"].toString().length() < 20 || st[k]["title"].toString().isEmpty()) ++empty; }
                    if (st.size() == 0 || tracks[t]["lessons"][l]["id"].toString().isEmpty()) ++empty;
                }
            const auto firstId = tracks[0]["lessons"][0]["id"].toString();
            const auto before = proc->getSettings().get ("lessonsDoneIds");
            bridge.handle (call ({ { "op", "course" }, { "done", firstId } }));
            const bool kept = proc->getSettings().get ("lessonsDoneIds").contains (firstId) && last (mu2::ev::course)["done"].toString().isEmpty() == false;
            const bool refused = ! bridge.handle (call ({ { "op", "course" }, { "done", "not-a-lesson" } }));
            proc->getSettings().set ("lessonsDoneIds", before);
            check (kept && refused && tracks.size() >= 5 && lessons >= 50 && steps > lessons && empty == 0, "Course library: every course, lesson and step of the classic Learn tab reaches the page with its words; a finished lesson is kept in the record the classic tab uses",
                   juce::String (tracks.size()) + " courses, " + juce::String (lessons) + " lessons, " + juce::String (steps) + " steps");
        }

        // ---- several windows: one leads
        {
            std::vector<std::pair<juce::Identifier, juce::var>> other;
            mu2::Bridge second (*proc, [&] (const juce::Identifier& id, const juce::var& v) { other.emplace_back (id, v); });
            const bool newestLeads = second.isLead() && ! bridge.isLead() && ! (bool) bridge.buildFrame()["lead"] && (bool) second.buildFrame()["lead"];
            bridge.handle (call ({ { "op", "active" } }));
            const bool touchedLeads = bridge.isLead() && ! second.isLead();
            second.handle (call ({ { "op", "hello" }, { "proto", 1 } }));
            second.handle (call ({ { "op", "active" } }));
            check (newestLeads && touchedLeads && second.isLead(), "Of several open windows the one opened or touched last is the lead; the rest are told to draw slowly");
        }
        check (bridge.isLead(), "When the lead window closes another takes over");

        host = {};
        bridge.handle (call ({ { "op", "begin" }, { "id", "outputGain" } }));
    }
    check (host.begun == 1 && host.ended == 1, "A control still held when the editor closes is let go for the host");
    proc->removeListener (&host);
    proc.reset();
    std::printf ("\n%s (%d failure%s)\n", failures == 0 ? "BRIDGE CHECK PASSED" : "BRIDGE CHECK FAILED", failures, failures == 1 ? "" : "s");
    return failures == 0 ? 0 : 1;
}

//====================================================================================== the real web view
class Session : private juce::Thread
{
public:
    Session() : juce::Thread ("stems")
    {
        procs.push_back (makeProcessor (head, Role::Vocal)); procs.push_back (makeProcessor (head, Role::Beat)); procs.push_back (makeProcessor (head, Role::Bass808));
        vocal.prepare ((float) kFs); beat.prepare ((float) kFs); bass.prepare ((float) kFs);
        startThread();
    }
    ~Session() override { stopThread (2000); }
    MUProcessor& get (int i) { return *procs[(size_t) i]; }

private:
    void run() override
    {
        juce::AudioBuffer<float> v (2, kBlock), b (2, kBlock), k (2, kBlock);
        juce::MidiBuffer midi;
        double next = juce::Time::getMillisecondCounterHiRes();
        while (! threadShouldExit())
        {
            for (int i = 0; i < kBlock; ++i)
            {
                const float vs = vocal.next() * 0.5f; v.setSample (0, i, vs); v.setSample (1, i, vs);
                float l, r; beat.next (l, r); b.setSample (0, i, l * 0.45f); b.setSample (1, i, r * 0.45f);
                const float ks = bass.next() * 0.25f; k.setSample (0, i, ks); k.setSample (1, i, ks);
            }
            head.seconds = head.seconds.load() + (double) kBlock / kFs;
            procs[0]->processBlock (v, midi); procs[1]->processBlock (b, midi); procs[2]->processBlock (k, midi);
            next += 1000.0 * (double) kBlock / kFs;
            const double wait = next - juce::Time::getMillisecondCounterHiRes();
            if (wait > 1.0) juce::Thread::sleep ((int) wait); else if (wait < -200.0) next = juce::Time::getMillisecondCounterHiRes();
        }
    }
    Head head;
    std::vector<std::unique_ptr<MUProcessor>> procs;
    synth::Vocal vocal; synth::Beat beat; synth::Bass808 bass;
};

struct Window : juce::DocumentWindow
{
    Window (MUProcessor& p, int x) : juce::DocumentWindow ("MU web check", juce::Colours::black, 0)
    {
        setUsingNativeTitleBar (true);
        editor = dynamic_cast<MUEditor*> (p.createEditor());
        setContentOwned (editor, true);
        setTopLeftPosition (40 + x, 40);
        setVisible (true);
    }
    MUEditor* editor = nullptr;
};

template <typename Fn> static bool waitFor (Fn&& condition, int timeoutMs)
{
    const double until = juce::Time::getMillisecondCounterHiRes() + timeoutMs;
    while (juce::Time::getMillisecondCounterHiRes() < until) { if (condition()) return true; pump (25); }
    return condition();
}

static int webChecks()
{
    juce::ScopedJuceInitialiser_GUI init;
    juce::String why;
    const bool available = mu2::WebEditor::isAvailable (&why);
    check (mu2::WebEditor::packedFileCount() > 0, "The interface is packed inside this build", juce::String (mu2::WebEditor::packedFileCount()) + " files");
    check (available, "This computer can show the web interface", why);
    if (! available) return 1;

    auto session = std::make_unique<Session>();
    Gestures host;
    session->get (0).addListener (&host);
    pump (500);

    // ---- open
    const double opened = juce::Time::getMillisecondCounterHiRes();
    auto first = std::make_unique<Window> (session->get (0), 0);
    first->editor->setInterface (true);
    auto* web = first->editor->getWebEditor();
    check (web != nullptr, "The editor switches to the web interface");
    if (web == nullptr) return 1;
    const bool greeted = waitFor ([&] { return web->hasPageSaidHello(); }, 30000);
    const double helloMs = juce::Time::getMillisecondCounterHiRes() - opened;
    check (greeted, "The page loads from the pack and greets the engine through the web view", juce::String (helloMs, 0) + " ms from opening the window");
    if (! greeted) { first.reset(); return 1; }

    const bool reported = waitFor ([&] { return web->getBridge().uiStatsCount() > 0; }, 30000);
    // the model takes a moment to load on a slow machine: wait for the 3D view to say how it went
    waitFor ([&] { return web->getBridge().lastUiStats()["webgl"].toString() != "starting"; }, 25000);
    const auto stats = web->getBridge().lastUiStats();
    const auto webgl = stats["webgl"].toString();
    if (reported)
    {
        note ("3D in this web view", webgl + (stats["renderer"].toString().isNotEmpty() ? ": " + stats["renderer"].toString() : juce::String()));
        waitFor ([&] { return web->getBridge().uiStatsCount() > 3; }, 9000);
        const auto s = web->getBridge().lastUiStats();
        note ("Drawing", juce::String ((int) s["fps"]) + " frames a second (aiming for " + juce::String ((int) s["target"]) + "), " + s["frameMs"].toString() + " ms a frame, slowest " + s["worstMs"].toString()
              + " ms; " + s["triangles"].toString() + " triangles in " + s["calls"].toString() + " draw calls; canvas " + s["width"].toString() + " by " + s["height"].toString() + " at pixel ratio " + s["dpr"].toString());
        const int sentA = web->getBridge().framesSent(); const double tA = juce::Time::getMillisecondCounterHiRes();
        pump (3000);
        const double sentHz = (web->getBridge().framesSent() - sentA) / ((juce::Time::getMillisecondCounterHiRes() - tA) / 1000.0);
        const auto s2 = web->getBridge().lastUiStats();
        const int inFlight = web->getBridge().framesSent() - (int) s2["framesSeen"];
        note ("Engine messages", "the engine sent " + juce::String (sentHz, 1) + " a second (it aims for " + juce::String (web->getBridge().currentFrameHz()) + "; fewer means this machine's main thread was busy); the page counted "
              + s2["engineHz"].toString() + " a second; " + juce::String (inFlight) + " sent but not yet counted at the page's last report");
        // Judged against what the engine managed to send, not against a fixed rate: on a busy build machine the
        // engine itself sends as few as nine a second, and the page counting seven of those is the page keeping up.
        check ((int) s2["engineHz"] >= juce::jmax (3, (int) (sentHz * 0.6)) && inFlight < 120, "Frames sent by the engine arrive at the page and do not pile up", s2["engineHz"].toString() + " a second counted, " + juce::String (inFlight) + " outstanding");
        if (webgl == "ok") check ((int) s["joints"] == 30 && (int) s["clips"] == 10, "The robot's model, skeleton and clips load", s["joints"].toString() + " joints, " + s["clips"].toString() + " clips");
    }
    else note ("3D in this web view", "the page never reported its drawing (no 3D, or no animation frames on this machine)");

    // ---- are the controls really on screen? Measured in the page itself: each kind of control is counted, its
    // place and size read, and the page is asked what is actually on top at its centre.
    {
        web->runScript (R"JS((() => {
            const out = { step: 7001, items: {} };
            for (const sel of ['.switch', '.knob', '.group', '.meters', '.bay-canvas', '.eq canvas, .eq svg']) {
                const all = [...document.querySelectorAll(sel)];
                const e = all[0];
                if (!e) { out.items[sel] = { n: 0 }; continue; }
                const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                out.items[sel] = { n: all.length, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
                                   display: cs.display, vis: cs.visibility, op: cs.opacity, bg: cs.backgroundImage.slice(0, 40),
                                   top: top ? (top.className && top.className.baseVal !== undefined ? top.className.baseVal : String(top.className)) + '<' + top.tagName + '>' : 'nothing' };
            }
            out.win = [innerWidth, innerHeight, document.documentElement.scrollHeight, devicePixelRatio];
            out.font = getComputedStyle(document.documentElement).fontSize;
            window.__muEngine.reportStats({ probe: JSON.stringify(out), step: 7001 });
        })())JS");
        const bool got = waitFor ([&] { return (int) web->getBridge().lastProbe()["step"] == 7001; }, 6000);
        note ("What the page says is on screen", got ? web->getBridge().lastProbe()["probe"].toString() : juce::String ("the page did not answer"));
        if (got)
        {
            const auto p = juce::JSON::parse (web->getBridge().lastProbe()["probe"].toString());
            const auto sw = p["items"][".switch"], kn = p["items"][".knob"];
            const int winH = (int) p["win"][1];
            check ((int) sw["n"] == 4 && (int) kn["n"] == 5 && (int) sw["w"] > 20 && (int) sw["h"] > 20 && (int) kn["w"] > 20 && (int) kn["h"] > 20
                     && (int) sw["y"] > 0 && (int) sw["y"] + (int) sw["h"] <= winH && (int) kn["y"] > 0 && (int) kn["y"] + (int) kn["h"] <= winH,
                   "The Overview page's four switches and five knobs are inside the window, with a real size",
                   "first switch " + sw["w"].toString() + "x" + sw["h"].toString() + " at y " + sw["y"].toString() + ", first knob " + kn["w"].toString() + "x" + kn["h"].toString() + " at y " + kn["y"].toString() + ", window " + juce::String (winH) + " high");
            const auto mt = p["items"][".meters"];
            check ((int) mt["h"] > 20 && (int) mt["y"] + (int) mt["h"] <= winH, "The meters fit inside the window", mt["h"].toString() + " high at y " + mt["y"].toString());
        }
    }

   #if JUCE_MAC
    // pictures of the screen with the real WebKit view on it, so what a Mac actually draws can be looked at:
    // one as it is, one with the 3D view switched off so a slow build machine has time to paint everything else
    {
        juce::ChildProcess shot;
        if (shot.start (juce::StringArray { "/usr/sbin/screencapture", "-x", "webcheck-mac.png" })) shot.waitForProcessToFinish (10000);
        note ("Screenshot", juce::File::getCurrentWorkingDirectory().getChildFile ("webcheck-mac.png").existsAsFile() ? "saved as webcheck-mac.png" : "could not be taken on this machine");
        web->runScript ("window.__muEngine.setOption('bot', 0);");
        pump (4000);
        juce::ChildProcess shot2;
        if (shot2.start (juce::StringArray { "/usr/sbin/screencapture", "-x", "webcheck-mac-controls.png" })) shot2.waitForProcessToFinish (10000);
        web->runScript ("window.__muEngine.setOption('bot', 1);");
        pump (2500);
    }
   #endif

    // ---- every page: it opens, every control on it is one of the engine's real parameters, and it fits the window
    {
        const char* pages[] = { "eq", "dynamics", "tone", "tune", "fx", "master", "presets", "learn", "setup", "overview" };
        juce::StringArray report;
        bool allGood = true;
        int step = 7100;
        web->runScript ("window.__muEngine.setOption('bot', 0);");          // the 3D view off, so a slow build machine has time to paint the pages
        pump (1500);
        for (auto* name : pages)
        {
            ++step;
            web->runScript ("window.__muEngine.view('" + juce::String (name) + "');");
            pump (1400);
            web->runScript (juce::String (R"JS((() => {
                const stage = document.querySelector('.stage').getBoundingClientRect();
                const inside = [...document.querySelectorAll('.stage .knob, .stage .switch, .stage .plate-button, .stage .rail-key, .stage canvas, .stage .module-body, .stage .shelf')]
                                   .filter((e) => !e.parentElement.closest('.module-stage .module-body, .shelf')).map((e) => e.getBoundingClientRect());
                const out = { page: document.querySelector('.unit').dataset.page, controls: document.querySelectorAll('.stage .knob, .stage .switch, .stage .choice').length,
                              things: inside.length, zero: inside.filter((r) => r.width < 4 || r.height < 4).length,
                              below: inside.filter((r) => r.bottom > innerHeight + 1).length, stage: [Math.round(stage.width), Math.round(stage.height)],
                              scroll: document.documentElement.scrollHeight - innerHeight, unknown: window.__muEngine.unknown,
                              flowing: [...document.querySelectorAll('canvas')].filter((c) => getComputedStyle(c).position !== 'absolute').length };
                window.__muEngine.reportStats({ probe: JSON.stringify(out), step: STEP });
            })())JS").replace ("STEP", juce::String (step)));
            const int want = step;
            const bool got = waitFor ([&] { return (int) web->getBridge().lastProbe()["step"] == want; }, 6000);
            const auto p = got ? juce::JSON::parse (web->getBridge().lastProbe()["probe"].toString()) : juce::var();
            const bool good = got && p["page"].toString() == name && (int) p["things"] > 0 && (int) p["zero"] == 0 && (int) p["below"] == 0 && (int) p["scroll"] <= 0
                              && p["unknown"].size() == 0 && (int) p["flowing"] == 0;
            allGood = allGood && good;
            report.add (juce::String (name) + (good ? ": " : ": NOT RIGHT ") + (got ? p["controls"].toString() + " controls, " + p["things"].toString() + " things drawn"
                        + ((int) p["zero"] > 0 ? ", " + p["zero"].toString() + " with no size" : juce::String()) + ((int) p["below"] > 0 ? ", " + p["below"].toString() + " below the window" : juce::String())
                        + (p["unknown"].size() > 0 ? ", unknown: " + juce::JSON::toString (p["unknown"], true) : juce::String()) : juce::String ("no answer")));
           #if JUCE_MAC
            if (juce::String (name) == "dynamics" || juce::String (name) == "presets" || juce::String (name) == "learn" || juce::String (name) == "fx")
            {
                juce::ChildProcess shot;
                if (shot.start (juce::StringArray { "/usr/sbin/screencapture", "-x", "webcheck-mac-" + juce::String (name) + ".png" })) shot.waitForProcessToFinish (10000);
            }
           #endif
        }
        check (allGood, "Every page opens; every control on it is a real parameter of the engine, has a size and is inside the window", report.joinIntoString ("; "));

        // the conversation: a sentence typed in the page reaches MU-01 in the plugin and an offer comes back
        web->runScript ("window.__muEngine.say('make it a bit warmer');");
        const bool offered = waitFor ([&] { return session->get (0).getAssistant().offer() != 0; }, 5000);
        web->runScript ("setTimeout(() => window.__muEngine.reportStats({ probe: JSON.stringify(window.__muEngine.talk), step: 7200 }), 600);");
        const bool told = waitFor ([&] { return (int) web->getBridge().lastProbe()["step"] == 7200; }, 6000);
        const auto talk = told ? juce::JSON::parse (web->getBridge().lastProbe()["probe"].toString()) : juce::var();
        web->runScript ("window.__muEngine.assistant('putBack');");
        const bool putBack = waitFor ([&] { return session->get (0).getAssistant().offer() == 0; }, 5000);
        check (offered && told && (int) talk["offer"] != 0 && talk["turns"].size() >= 2 && putBack, "A sentence typed in the page reaches MU-01, his offer comes back to the page, and Put back takes it away",
               told ? talk["turns"][talk["turns"].size() - 1]["text"].toString().substring (0, 90) : juce::String ("the page did not answer"));
        web->runScript ("window.__muEngine.setOption('bot', 1);");
        pump (2500);
    }

    // ---- the page moves a control; the host sees one gesture
    host = {};
    web->runScript ("window.__muEngine.want(['outputGain']); setTimeout(() => window.__muEngine.tap('outputGain', -6), 150);");
    const bool moved = waitFor ([&] { return std::abs (session->get (0).getParam (ids::outputGain) + 6.0f) < 0.01f && host.ended > 0; }, 5000);
    check (moved && host.begun == 1 && host.ended == 1, "A control moved in the page changes the engine's parameter as one gesture", "output " + juce::String (session->get (0).getParam (ids::outputGain), 2) + " dB, begun " + juce::String (host.begun) + ", ended " + juce::String (host.ended));

    // ---- the engine moves a control; the page hears of it
    session->get (0).setParam (ids::outputGain, 3.0f);
    pump (400);
    web->runScript ("window.__muEngine.reportStats({ probe: window.__muEngine.values.get('outputGain')[0], step: 7002 });");
    const bool echoed = waitFor ([&] { return (int) web->getBridge().lastProbe()["step"] == 7002; }, 5000);
    check (echoed && std::abs ((double) web->getBridge().lastProbe()["probe"] - 3.0) < 0.01, "A change made by the engine reaches the page", juce::JSON::toString (web->getBridge().lastProbe(), true));
    check (web->getBridge().refusedCalls() == 0, "The page made no call the engine had to refuse", juce::String (web->getBridge().refusedCalls()) + " refused");

    // ---- resize
    bool survivedResize = true;
    int step = 100;
    for (auto size : { juce::Point<int> (885, 540), juce::Point<int> (1770, 1080), juce::Point<int> (1180, 720) })
    {
        first->editor->setSize (size.x, size.y);
        ++step;
        // ask until the page reports the new width (a web view takes a moment to follow its window)
        const bool ok = waitFor ([&]
        {
            web->runScript ("window.__muEngine.reportStats({ probe: window.innerWidth, step: " + juce::String (step) + " });");
            pump (120);
            const auto p = web->getBridge().lastProbe();
            return p.isObject() && (int) p["step"] == step && std::abs ((double) p["probe"] * (double) first->editor->getDesktopScaleFactor() - (double) size.x) < (double) size.x * 0.03 + 2.0;
        }, 6000);
        survivedResize = survivedResize && ok;
        note ("Page width at window width " + juce::String (size.x), web->getBridge().lastProbe()["probe"].toString());
    }
    check (survivedResize, "The page follows the window through three sizes");

    // ---- hidden windows cost nothing
    const int beforeHide = web->getBridge().uiStatsCount();
    first->setVisible (false);
    pump (600);
    const bool paused = web->getBridge().isPaused();
    const int atHide = web->getBridge().uiStatsCount();
    pump (4500);
    const int afterHide = web->getBridge().uiStatsCount();
    check (paused && afterHide - atHide <= 1, "A hidden window: the engine stops sending and the page stops drawing", juce::String (afterHide - atHide) + " drawing reports in 4.5 hidden seconds (" + juce::String (beforeHide) + " before)");
    first->setVisible (true);
    const bool resumed = waitFor ([&] { return ! web->getBridge().isPaused() && (! reported || web->getBridge().uiStatsCount() > afterHide); }, 9000);
    check (resumed, "Shown again, it carries on");
    if (reported) note ("The page's own safeguard", juce::String ((int) web->getBridge().lastUiStats()["governor"] == 0 ? "3D kept up, nothing was stepped down" : (int) web->getBridge().lastUiStats()["governor"] == 1 ? "3D was too slow here: stepped down to low graphics" : (int) web->getBridge().lastUiStats()["governor"] == 2 ? "3D was too slow here: stepped down to performance mode" : "3D was too slow here: the robot was switched off"));

    // ---- the page's own size switch (the web view covers the corner a native interface is dragged by)
    web->runScript ("window.__muEngine.setSize(2);");
    const bool grew = waitFor ([&] { return first->editor->getWidth() == 1475; }, 4000);
    web->runScript ("window.__muEngine.setSize(1);");
    check (grew && waitFor ([&] { return first->editor->getWidth() == 1180; }, 4000), "The page's size switch resizes the plugin window", "large was " + juce::String (grew ? 1475 : first->editor->getWidth()) + " wide");

    // ---- classic and back, three times
    bool switched = true;
    for (int i = 0; i < 3 && switched; ++i)
    {
        first->editor->setInterface (false);
        pump (300);
        switched = switched && ! first->editor->isWebInterface();
        first->editor->setInterface (true);
        auto* again = first->editor->getWebEditor();
        switched = switched && again != nullptr && waitFor ([&] { return again->hasPageSaidHello(); }, 20000);
    }
    check (switched, "Switching to the classic interface and back three times works each time");
    web = first->editor->getWebEditor();

    // ---- the page's own way back to the classic interface
    if (web != nullptr)
    {
        web->runScript ("window.__muEngine.goClassic();");
        check (waitFor ([&] { return ! first->editor->isWebInterface(); }, 5000), "The page's Classic interface button brings the classic interface back");
        first->editor->setInterface (true);
        web = first->editor->getWebEditor();
        if (web != nullptr) waitFor ([&] { return web->hasPageSaidHello(); }, 20000);
    }

    // ---- three instances at once
    const double t3 = juce::Time::getMillisecondCounterHiRes();
    auto second = std::make_unique<Window> (session->get (1), 60);
    auto third = std::make_unique<Window> (session->get (2), 120);
    second->editor->setInterface (true); third->editor->setInterface (true);
    auto* w2 = second->editor->getWebEditor(); auto* w3 = third->editor->getWebEditor();
    const bool allUp = w2 != nullptr && w3 != nullptr && waitFor ([&] { return w2->hasPageSaidHello() && w3->hasPageSaidHello(); }, 40000);
    check (allUp, "Three instances show the web interface at the same time", juce::String (juce::Time::getMillisecondCounterHiRes() - t3, 0) + " ms for the second and third to greet");
    if (allUp && reported)
    {
        pump (7000);
        for (auto* w : { first->editor->getWebEditor(), w2, w3 })
            if (w != nullptr) note ("With three open", juce::String ((int) w->getBridge().lastUiStats()["fps"]) + " frames a second (aiming for " + w->getBridge().lastUiStats()["target"].toString() + "), " + w->getBridge().lastUiStats()["frameMs"].toString() + " ms a frame, lead: " + (w->getBridge().isLead() ? "yes" : "no")
                                    + ", 3D: " + w->getBridge().lastUiStats()["webgl"].toString() + ", safeguard level " + w->getBridge().lastUiStats()["governor"].toString());
        int leads = 0;
        for (auto* w : { first->editor->getWebEditor(), w2, w3 }) if (w != nullptr && w->getBridge().isLead()) ++leads;
        check (leads == 1 && w3->getBridge().isLead(), "With three open, exactly one (the last opened) is drawing at full rate");
    }

    // ---- close in a mixed order, reopen one, close everything
    second.reset(); pump (300);
    first.reset(); pump (300);
    auto reopened = std::make_unique<Window> (session->get (0), 0);
    reopened->editor->setInterface (true);
    auto* wr = reopened->editor->getWebEditor();
    check (wr != nullptr && waitFor ([&] { return wr->hasPageSaidHello(); }, 20000), "An editor that was closed opens again");
    third.reset(); reopened.reset(); pump (500);
    session->get (0).removeListener (&host);
    session.reset();
    check (true, "Every window and instance was closed without a crash");

    auto* o = new juce::DynamicObject();
    o->setProperty ("platform", juce::SystemStats::getOperatingSystemName());
    o->setProperty ("cpu", juce::SystemStats::getCpuModel());
    o->setProperty ("helloMs", helloMs);
    o->setProperty ("results", report);
    juce::File::getCurrentWorkingDirectory().getChildFile ("webcheck.json").replaceWithText (juce::JSON::toString (juce::var (o)));
    std::printf ("\n%s (%d failure%s)\n", failures == 0 ? "WEB CHECK PASSED" : "WEB CHECK FAILED", failures, failures == 1 ? "" : "s");
    return failures == 0 ? 0 : 1;
}

int main (int argc, char** argv)
{
    const juce::String mode = argc > 1 ? argv[1] : "bridge";
    return mode == "web" ? webChecks() : bridgeChecks();
}
