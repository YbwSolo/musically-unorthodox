#include "../learn/Course.h"
#include "../ui/HelpText.h"
#include "Bridge.h"
#include "../PluginProcessor.h"

namespace mu2
{
using namespace mu;

namespace
{
juce::var object (std::initializer_list<std::pair<const char*, juce::var>> fields)
{
    auto* o = new juce::DynamicObject();
    for (auto& f : fields) o->setProperty (f.first, f.second);
    return juce::var (o);
}

// two decimals is finer than anything the page draws, and keeps the messages short
double r2 (double v) { return std::isfinite (v) ? std::round (v * 100.0) / 100.0 : -120.0; }
double r3 (double v) { return std::isfinite (v) ? std::round (v * 1000.0) / 1000.0 : 0.0; }

bool isNumber (const juce::var& v) { return v.isInt() || v.isInt64() || v.isDouble(); }

const juce::StringArray& optionKeys()
{
    static const juce::StringArray k { "fps", "quality", "bot", "gfx" };
    return k;
}
}

Bridge*& Bridge::lead() { static Bridge* b = nullptr; return b; }
std::vector<Bridge*>& Bridge::all() { static std::vector<Bridge*> v; return v; }

Bridge::Bridge (MUProcessor& p, Emit e) : proc (p), emit (std::move (e))
{
    all().push_back (this);
    takeLead();                 // the window just opened is the one being looked at
}

Bridge::~Bridge()
{
    endAllGestures();
    // a lesson's sound belongs to the window it was started from: when the window goes, so does the sound, and its memory
    if (proc.getBooth().isArmed()) { proc.getBooth().play (false); proc.getBooth().release(); }
    auto& list = all();
    list.erase (std::remove (list.begin(), list.end(), this), list.end());
    if (lead() == this) lead() = list.empty() ? nullptr : list.back();
}

bool Bridge::refuse (const juce::String& op, const juce::String& why)
{
    ++refused;
    if (emit) emit (ev::error, object ({ { "op", op }, { "why", why } }));
    return false;
}

Bridge::Attached* Bridge::find (const juce::var& id)
{
    if (! id.isString()) return nullptr;
    auto it = attachments.find (id.toString());
    return it == attachments.end() ? nullptr : &it->second;
}

juce::var Bridge::valueOf (juce::RangedAudioParameter& p)
{
    juce::Array<juce::var> a;
    a.add (std::round ((double) p.convertFrom0to1 (p.getValue()) * 1000.0) / 1000.0);   // real units
    a.add (std::round ((double) p.getValue() * 10000.0) / 10000.0);               // 0..1, as the host sees it
    a.add (p.getCurrentValueAsText());
    return a;
}

juce::var Bridge::describe (juce::RangedAudioParameter& p) const
{
    const auto& range = p.getNormalisableRange();
    auto* o = new juce::DynamicObject();
    o->setProperty ("name", p.getName (64));
    o->setProperty ("unit", p.getLabel());
    o->setProperty ("min", range.start);
    o->setProperty ("max", range.end);
    o->setProperty ("def", p.convertFrom0to1 (p.getDefaultValue()));
    o->setProperty ("defN", p.getDefaultValue());
    {
        // the same plain-language explanation the classic interface shows in its info bar
        auto key = p.getParameterID();
        if (key.startsWith ("eqB") && key.length() > 4 && juce::CharacterFunctions::isDigit (key[3])) key = "eq." + key.substring (4).toLowerCase();
        const auto help = helpFor (key);
        if (help.body.isNotEmpty()) o->setProperty ("help", help.body);
    }
    if (auto* choice = dynamic_cast<juce::AudioParameterChoice*> (&p))
    {
        o->setProperty ("kind", "choice");
        juce::Array<juce::var> names;
        for (auto& s : choice->choices) names.add (s);
        o->setProperty ("choices", names);
    }
    else if (dynamic_cast<juce::AudioParameterBool*> (&p) != nullptr) o->setProperty ("kind", "bool");
    else o->setProperty ("kind", "float");
    return juce::var (o);
}

bool Bridge::subscribe (const juce::var& ids)
{
    auto* list = ids.getArray();
    if (list == nullptr) return refuse ("subscribe", "ids must be a list");
    if (list->size() > kMaxSubscriptions) return refuse ("subscribe", "too many ids");

    auto* meta = new juce::DynamicObject();
    auto* values = new juce::DynamicObject();
    juce::Array<juce::var> unknown;
    for (auto& v : *list)
    {
        if (! v.isString()) { unknown.add (v.toString()); continue; }
        const auto id = v.toString();
        auto* param = proc.apvts.getParameter (id);
        if (param == nullptr) { unknown.add (id); continue; }
        auto& slot = attachments[id];
        if (slot.attachment == nullptr)
        {
            if ((int) attachments.size() > kMaxSubscriptions) { attachments.erase (id); return refuse ("subscribe", "too many ids"); }
            slot.param = param;
            juce::WeakReference<Bridge> weak (this);
            slot.attachment = std::make_unique<juce::ParameterAttachment> (*param, [weak, id] (float) { if (weak != nullptr) weak->dirty.insert (id); });
        }
        meta->setProperty (id, describe (*param));
        values->setProperty (id, valueOf (*param));
    }
    if (emit) emit (ev::params, object ({ { "meta", juce::var (meta) }, { "values", juce::var (values) }, { "unknown", unknown } }));
    return unknown.isEmpty();
}

bool Bridge::handle (const juce::var& message)
{
    if (! message.isObject()) return refuse ("?", "a call must be an object");
    const auto opVar = message["op"];
    if (! opVar.isString()) return refuse ("?", "a call needs an op");
    const auto op = opVar.toString();

    if (op == "hello")
    {
        // a page that has just loaded (or reloaded): nothing it was holding is held any more
        endAllGestures();
        greeted = true;
        view = "overview"; dynPrimed = false;        // a page that has just loaded is showing its first page
        if (proc.getBooth().isPlaying()) proc.getBooth().play (false);
        lastEqHash = 0;
        lastState.clear();
        if (emit) emit (ev::hello, buildHello());
        return true;
    }
    if (! greeted) return refuse (op, "say hello first");

    if (op == "subscribe") return subscribe (message["ids"]);

    if (op == "active") { takeLead(); return true; }       // the pointer is in this window

    if (op == "begin" || op == "end" || op == "set")
    {
        takeLead();
        auto* slot = find (message["id"]);
        if (slot == nullptr) return refuse (op, "unknown or unsubscribed parameter");
        const auto id = message["id"].toString();
        if (op == "begin")
        {
            if (gesturing.insert (id).second) slot->attachment->beginGesture();
            return true;
        }
        if (op == "end")
        {
            if (gesturing.erase (id) > 0) slot->attachment->endGesture();
            return true;
        }
        float real = 0.0f;
        if (isNumber (message["n"]))
        {
            const double n = (double) message["n"];
            if (! std::isfinite (n)) return refuse (op, "value is not a number");
            real = slot->param->convertFrom0to1 ((float) juce::jlimit (0.0, 1.0, n));
        }
        else if (isNumber (message["v"]))
        {
            const double v = (double) message["v"];
            if (! std::isfinite (v)) return refuse (op, "value is not a number");
            const auto& range = slot->param->getNormalisableRange();
            real = juce::jlimit (range.start, range.end, (float) v);
        }
        else return refuse (op, "set needs n (0 to 1) or v (real units)");

        if (gesturing.count (id) > 0) slot->attachment->setValueAsPartOfGesture (real);
        else slot->attachment->setValueAsCompleteGesture (real);
        dirty.insert (id);
        return true;
    }

    if (op == "option")
    {
        const auto key = message["key"].toString();
        if (! optionKeys().contains (key)) return refuse (op, "unknown option");
        int value = 0;
        if (key == "fps") value = (int) message["value"] == 30 ? 30 : 60;
        else if (key == "quality") value = juce::jlimit (0, 1, (int) message["value"]);
        else if (key == "gfx") value = juce::jlimit (0, 3, (int) message["value"]);       // performance, low, standard, high
        else value = (int) message["value"] != 0 ? 1 : 0;
        proc.getSettings().set ("ui2." + key, value);
        return true;
    }

    if (op == "stats")
    {
        // the page's own measurements of its drawing; kept for the diagnostics and the build-machine check
        if (! message["data"].isObject()) return refuse (op, "stats need data");
        if (message["data"].hasProperty ("probe")) { probe = message["data"]; return true; }
        uiStats = message["data"];
        ++statsSeen;
        // The page says which frame it had reached when it wrote this. If it is far behind what has been sent,
        // messages are piling up faster than it can take them: send fewer until it has caught up.
        if (isNumber (uiStats["lastFrameT"]) && (double) uiStats["lastFrameT"] > 0.0)
        {
            const double behindMs = (double) juce::Time::getMillisecondCounter() - (double) uiStats["lastFrameT"];
            if (behindMs > 600.0) frameHz = juce::jmax (8, frameHz / 2);
            else if (behindMs < 200.0) frameHz = 30;
        }
        return true;
    }

    if (op == "command")
    {
        // The command system does all the checking; the bridge only carries the request and the answer.
        // `ref` is the page's own number for the request, echoed so it can match the answer to it.
        auto& center = proc.commands;
        const auto action = message["action"].toString();
        auto* answer = new juce::DynamicObject();
        answer->setProperty ("action", action);
        if (message.hasProperty ("ref")) answer->setProperty ("ref", message["ref"]);
        const int token = isNumber (message["token"]) ? (int) message["token"] : 0;
        if (action == "list") answer->setProperty ("commands", center.catalogue());
        else if (action == "plan")
        {
            const auto plan = center.plan (message["commands"]);
            answer->setProperty ("ok", plan.ok()); answer->setProperty ("token", plan.token);
            if (! plan.ok()) answer->setProperty ("error", plan.error);
            juce::Array<juce::var> lines; for (auto& l : plan.summary) lines.add (l);
            answer->setProperty ("summary", lines);
            juce::Array<juce::var> changes;
            for (auto& c : plan.changes) { auto* o = new juce::DynamicObject(); o->setProperty ("id", c.paramId); o->setProperty ("label", c.label); o->setProperty ("from", c.fromText); o->setProperty ("to", c.toText); changes.add (o); }
            answer->setProperty ("changes", changes);
        }
        else if (action == "preview") answer->setProperty ("ok", center.preview (token, (bool) message["on"]));
        else if (action == "apply")   answer->setProperty ("ok", center.apply (token));
        else if (action == "discard") { center.discard (token); answer->setProperty ("ok", true); }
        else if (action == "undo")    answer->setProperty ("did", center.undo());
        else if (action == "redo")    answer->setProperty ("did", center.redo());
        else if (action != "status")  return refuse (op, "unknown command action");
        answer->setProperty ("canUndo", center.canUndo()); answer->setProperty ("canRedo", center.canRedo()); answer->setProperty ("previewing", center.previewing());
        if (emit) emit (ev::command, juce::var (answer));
        return true;
    }

    if (op == "view")
    {
        // which page is showing, so only what that page draws is sent
        static const juce::StringArray pages { "overview", "eq", "dynamics", "tone", "tune", "fx", "master", "presets", "learn", "setup" };
        const auto page = message["page"].toString();
        if (! pages.contains (page)) return refuse (op, "unknown page");
        if (page != view) { view = page; dynPrimed = false; lastEqHash = 0; }
        if (view != "learn" && proc.getBooth().isPlaying()) proc.getBooth().play (false);      // a lesson's sound never follows you to another page
        return true;
    }

    if (op == "action")
    {
        // The buttons that work something out and set it, as on the classic pages. Each is one step of undo.
        const auto name = message["name"].toString();
        const auto before = proc.commands.capture();
        juce::String text, title;
        if (name == "comp.auto")        { text = proc.autoCompressor(); title = "Compressor set for this track"; }
        else if (name == "key.find")    { text = proc.findKey();        title = "Key found"; }
        else if (name == "reverb.fit")  { text = proc.fitReverb();      title = "Reverb fitted to this track"; }
        else if (name == "tone.fit")    { text = proc.fitTone();        title = "EQ fitted to this voice"; }
        else if (name == "eq.reset")    { proc.resetEQ(); text = "The EQ is flat again."; title = "EQ reset"; }
        else return refuse (op, "unknown action");
        if (title.isNotEmpty()) proc.commands.record (before, title);
        auto* o = new juce::DynamicObject();
        o->setProperty ("name", name); o->setProperty ("text", text);
        if (message.hasProperty ("ref")) o->setProperty ("ref", message["ref"]);
        if (emit) emit (ev::note, juce::var (o));
        return true;
    }

    if (op == "course")
    {
        // Every course, lesson and step of the classic Learn tab, as words. The pictures that go with the steps are
        // drawn by the classic interface and are not sent; the lessons read complete without them.
        juce::Array<juce::var> all;
        for (auto& track : course::tracks())
        {
            juce::Array<juce::var> lessons;
            for (auto& lesson : track.lessons)
            {
                juce::Array<juce::var> steps;
                for (auto& step : lesson.steps) steps.add (object ({ { "title", juce::String::fromUTF8 (step.title) }, { "text", juce::String::fromUTF8 (step.text) } }));
                lessons.add (object ({ { "id", lesson.id }, { "chapter", juce::String::fromUTF8 (lesson.chapter) }, { "title", juce::String::fromUTF8 (lesson.title) }, { "level", lesson.level },
                                       { "tab", lesson.tab }, { "try", lesson.tryLabel != nullptr ? juce::String::fromUTF8 (lesson.tryLabel) : juce::String() }, { "steps", steps } }));
            }
            all.add (object ({ { "name", juce::String::fromUTF8 (track.name) }, { "about", juce::String::fromUTF8 (track.about) }, { "lessons", lessons } }));
        }
        // Finished lessons are kept where the classic Learn tab keeps them, so progress is one record for both.
        juce::StringArray done;
        done.addTokens (proc.getSettings().get ("lessonsDoneIds"), ",", "");
        done.removeEmptyStrings();
        if (message["done"].isString())
        {
            const auto id = message["done"].toString();
            bool real = false;
            for (auto& track : course::tracks()) for (auto& lesson : track.lessons) real = real || id == lesson.id;
            if (! real) return refuse (op, "no such lesson");
            if (! done.contains (id)) { done.add (id); proc.getSettings().set ("lessonsDoneIds", done.joinIntoString (",")); }
        }
        juce::Array<juce::var> finished;
        for (auto& d : done) finished.add (d);
        if (emit) emit (ev::course, object ({ { "tracks", all }, { "done", finished } }));
        return true;
    }

    if (op == "ab")
    {
        // Two full sets of settings to flip between. Going to the other side is one step of undo.
        const auto before = proc.commands.capture();
        proc.switchAB();
        proc.commands.record (before, proc.getABSlot() == 0 ? "Switched to A" : "Switched to B");
        sinceState = 1.0e9;
        return true;
    }

    if (op == "mastering")
    {
        // The mastering assistant, as on the classic Master tab. Each call answers in words; the page shows them.
        const auto action = message["action"].toString();
        juce::String text;
        if (action == "start")          text = proc.startMastering();
        else if (action == "finish")    text = proc.finishMastering();
        else if (action == "cancel")    { proc.cancelMastering(); text = "Stopped. Nothing was changed."; }
        else if (action == "restyle")   text = proc.restyleMaster();
        else if (action == "undo")      text = proc.undoMaster();
        else if (action == "beMaster")  { const auto before = proc.commands.capture(); proc.setParam (ids::role, (float) Role::Master); proc.commands.record (before, "This track set as the master"); text = "This plugin is now the master. Keep it last on the Stereo Out."; }
        else if (action == "refStart")  text = proc.startReferencePass();
        else if (action == "refFinish") text = proc.finishReferencePass();
        else if (action == "refClear")  { proc.clearMasterReference(); text = "Reference cleared."; }
        else if (action == "refFile")
        {
            juce::WeakReference<Bridge> safe (this);
            chooser = std::make_unique<juce::FileChooser> ("Choose a finished song to lean towards", juce::File(), "*.wav;*.aif;*.aiff;*.flac;*.mp3;*.m4a");
            chooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles, [safe] (const juce::FileChooser& c)
            {
                if (safe == nullptr || c.getResult() == juce::File()) return;
                const auto said = safe->proc.loadReferenceFile (c.getResult());
                if (safe->emit) { safe->emit (ev::note, object ({ { "name", "mastering" }, { "text", said } })); safe->emit (ev::mastering, safe->buildMastering()); }
            });
            return true;
        }
        else if (action == "compare")   proc.setMasterCompare ((int) message["mode"]);
        else if (action != "status") return refuse (op, "unknown action");
        if (text.isNotEmpty() && emit) emit (ev::note, object ({ { "name", "mastering" }, { "text", text } }));
        if (emit) emit (ev::mastering, buildMastering());
        sinceMastering = 0.0;
        return true;
    }

    if (op == "session")
    {
        // The Overview page's session panel: the same balance MU-01 does when asked, and one track's level by hand.
        const auto action = message["action"].toString();
        juce::String text;
        if (action == "balance") text = proc.getAssistant().balanceSession();
        else if (action == "back") text = proc.getAssistant().levelsBack();
        else if (action == "trim")
        {
            auto* client = proc.getBus().clientAt ((int) message["slot"]);
            if (client == nullptr || ! message["db"].isDouble() && ! message["db"].isInt()) return refuse (op, "no such track");
            client->setTrimDb (juce::jlimit (-24.0f, 24.0f, (float) (double) message["db"]));
        }
        else if (action != "list") return refuse (op, "unknown action");
        if (text.isNotEmpty() && emit) emit (ev::note, object ({ { "name", "session" }, { "text", text } }));
        if (emit) emit (ev::session, buildSession());
        sinceSession = 0.0;
        return true;
    }

    if (op == "stutter")
    {
        // Smart Stutter: capture a phrase, pick the sound to repeat, shape the run that leads into it.
        const auto action = message["action"].toString();
        auto& st = proc.getStutter();
        juce::String text;
        if (action == "capture") text = proc.stutterCapture (message["word"].isInt() ? (int) message["word"] : 0);
        else if (action == "stop") proc.stutterStop();
        else if (action == "word") text = proc.stutterChooseWord ((int) message["word"]);
        else if (action == "slice")
        {
            if (! message["start"].isDouble() && ! message["start"].isInt()) return refuse (op, "no start");
            text = proc.stutterChoose ((double) message["start"], (double) message["length"]);
        }
        else if (action == "set")
        {
            auto s = st.settings();
            auto num = [&] (const char* key, float& into) { const auto v = message[key]; if (v.isDouble() || v.isInt()) into = (float) (double) v; };
            if (message["on"].isBool()) s.on = (bool) message["on"];
            if (message["reverse"].isBool()) s.reverse = (bool) message["reverse"];
            if (message["repeats"].isInt() || message["repeats"].isDouble()) s.repeats = juce::roundToInt ((double) message["repeats"]);
            num ("step", s.stepBeats); num ("gate", s.gate); num ("fade", s.fadeIn); num ("speed", s.speedUp);
            num ("pitch", s.pitchRise); num ("spread", s.spread); num ("level", s.levelDb);
            text = proc.stutterSet (s);
        }
        else if (action == "audition") { if (st.hasSlice()) st.audition(); else text = "There is nothing to play yet: capture a phrase first."; }
        else if (action == "clear") text = proc.stutterClear();
        else if (action != "status") return refuse (op, "unknown action");
        if (text.isNotEmpty() && emit) emit (ev::note, object ({ { "name", "stutter" }, { "text", text } }));
        if (emit) emit (ev::stutter, buildStutter());
        sinceStutter = 0.0;
        return true;
    }

    if (op == "presets") return handlePresets (message);
    if (op == "practice") return handlePractice (message);

    if (op == "assistant")
    {
        auto& mu01 = proc.getAssistant();
        const auto action = message["action"].toString();
        if (action == "say")
        {
            if (! message["text"].isString()) return refuse (op, "say needs text");
            mu01.say (message["text"].toString());
        }
        else if (action == "keep") mu01.keep();
        else if (action == "putBack") mu01.putBack();
        else if (action == "compare") mu01.compare ((bool) message["on"]);
        else if (action == "clear") mu01.clear();
        else if (action == "context") mu01.setContext (message["text"].toString().substring (0, 600));
        else if (action != "status") return refuse (op, "unknown assistant action");
        talkVersion = mu01.version();
        if (emit) emit (ev::assistant, mu01.state());
        return true;
    }

    if (op == "tutor")
    {
        // the language model MU-01 thinks with: the same install, cancel and remove the classic Settings panel has
        const auto action = message["action"].toString();
        if (action == "install") proc.getAI().installBuiltIn();
        else if (action == "cancel") proc.getAI().cancelInstall();
        else if (action == "remove") proc.getAI().removeBuiltIn();
        else if (action == "refresh") proc.getAI().refresh();
        else return refuse (op, "unknown tutor action");
        lastState.clear();
        return true;
    }

    if (op == "engine")
    {
        // which generation of the sound engine this instance runs. Old songs open on the one they were saved with;
        // this is the switch that moves one, and it is one step of nothing: it can simply be switched back.
        if (! isNumber (message["value"])) return refuse (op, "engine needs a value");
        proc.setEngineVersion ((int) message["value"]);
        lastState.clear();
        return true;
    }

    if (op == "update")
    {
        // the same two things the classic interface's buttons do; the updater itself decides what is allowed
        const auto action = message["action"].toString();
        if (action == "check") proc.getUpdater().checkNow();
        else if (action == "install") proc.getUpdater().installNow();
        else return refuse (op, "unknown update action");
        return true;
    }

    if (op == "size")
    {
        if (! isNumber (message["value"])) return refuse (op, "size needs a value");
        const int size = juce::jlimit (0, 2, (int) message["value"]);
        if (onSizeRequested) onSizeRequested (size);
        return true;
    }

    if (op == "interface")
    {
        if (message["value"].toString() != "classic") return refuse (op, "unknown interface");
        if (onClassicRequested) onClassicRequested();
        return true;
    }

    return refuse (op, "unknown op");
}

void Bridge::endAllGestures()
{
    for (auto& id : gesturing)
        if (auto it = attachments.find (id); it != attachments.end()) it->second.attachment->endGesture();
    gesturing.clear();
}

void Bridge::setPaused (bool shouldPause)
{
    if (shouldPause == paused) return;
    paused = shouldPause;
    if (paused) { endAllGestures(); if (proc.getBooth().isPlaying()) proc.getBooth().play (false); }
    else { lastEqHash = 0; lastState.clear(); for (auto& a : attachments) dirty.insert (a.first); }
}

void Bridge::flushParams()
{
    if (dirty.empty() || ! emit) return;
    auto* values = new juce::DynamicObject();
    for (auto& id : dirty)
        if (auto it = attachments.find (id); it != attachments.end()) values->setProperty (id, valueOf (*it->second.param));
    dirty.clear();
    emit (ev::params, object ({ { "values", juce::var (values) } }));
}

void Bridge::tick (double dt)
{
    proc.pumpAnalysis();          // the old interface did this every frame; the analyser must keep moving under the new one
    if (paused || ! greeted || ! emit) return;
    dt = juce::jlimit (0.0, 0.25, dt);

    flushParams();

    sinceFrame += dt;
    if (sinceFrame >= 1.0 / (double) frameHz) { sinceFrame = std::fmod (sinceFrame, 1.0 / (double) frameHz); ++sentFrames; emit (ev::frame, buildFrame()); }

    // The spectrum is drawn large on the pages with a display. On the others only the little screen on MU-01's console shows it:
    // a few times a second is plenty there, and with the robot off it is not sent at all.
    const bool showsEq = view == "overview" || view == "eq";
    // the tool pages each have a live display with the spectrum in it
    const bool showsScope = view == "tone" || view == "tune" || view == "fx" || view == "master";
    const double specEvery = (showsEq || showsScope) ? 1.0 / 15.0 : (proc.getSettings().getInt ("ui2.bot", 1) != 0 ? 1.0 / 5.0 : 1.0e9);
    sinceMastering += dt;
    if (view == "master" && sinceMastering >= 0.25) { sinceMastering = 0.0; emit (ev::mastering, buildMastering()); }
    sinceStutter += dt;
    {
        // while it listens the page follows it; when a capture has been looked at, the page is told once what was found
        const bool busy = proc.getStutter().isBusy() || proc.isStutterWaiting();
        if (proc.getStutterNoteCount() != stutterSeen)
        {
            stutterSeen = proc.getStutterNoteCount();
            emit (ev::note, object ({ { "name", "stutter" }, { "text", proc.getStutterNote() } }));
            emit (ev::stutter, buildStutter()); sinceStutter = 0.0;
        }
        else if ((busy || stutterWasBusy) && sinceStutter >= 0.2) { sinceStutter = 0.0; emit (ev::stutter, buildStutter()); }
        stutterWasBusy = busy;
    }
    sinceSession += dt;
    if (view == "overview" && sinceSession >= 0.5) { sinceSession = 0.0; emit (ev::session, buildSession()); }
    sinceSpec += dt;
    if (sinceSpec >= specEvery) { sinceSpec = 0.0; emit (ev::spec, buildSpec()); }

    sinceEq += dt;
    if (sinceEq >= (showsEq ? 1.0 / 30.0 : 1.0 / 6.0))
    {
        sinceEq = 0.0;
        juce::uint64 hash = 0;
        auto eq = buildEq (&hash);
        if (hash != lastEqHash) { lastEqHash = hash; emit (ev::eq, eq); }
    }

    if (view == "dynamics")
    {
        sinceDyn += dt;
        if (sinceDyn >= 1.0 / 30.0) { sinceDyn = 0.0; sendDyn(); }
    }

    if (const auto fitted = proc.takeFitNote(); fitted.isNotEmpty())
        emit (ev::note, object ({ { "name", "fit" }, { "text", fitted } }));

    auto& mu01 = proc.getAssistant();
    mu01.tick();
    sinceTalk += dt;
    if (mu01.version() != talkVersion || (mu01.busy() && sinceTalk >= 0.25))
    {
        sinceTalk = 0.0; talkVersion = mu01.version();
        emit (ev::assistant, mu01.state());
    }

    if (view == "learn" && proc.getBooth().isArmed())
    {
        sincePractice += dt;
        if (sincePractice >= 1.0 / 20.0) { sincePractice = 0.0; emit (ev::practice, buildPractice (false)); }
    }

    sinceState += dt;
    if (sinceState >= 0.25)
    {
        sinceState = 0.0;
        auto s = buildState();
        const auto text = juce::JSON::toString (s, true);
        if (text != lastState) { lastState = text; emit (ev::state, s); }
    }
}

juce::var Bridge::buildHello() const
{
    auto& settings = proc.getSettings();
    juce::Array<juce::var> hz;
    hz.add (curveHz (0)); hz.add (curveHz (kCurvePoints - 1));
    return object ({
        { "proto", kProtocol },
        { "version", juce::String (MU_VERSION_STRING) },
        { "build", (int) MU_BUILD_NUMBER },
       #if MU_PREVIEW
        { "preview", true },
       #else
        { "preview", false },
       #endif
        { "platform", juce::SystemStats::getOperatingSystemName() },
        { "eqBands", kNumEQBands },
        { "curvePoints", kCurvePoints },
        { "curveHz", hz },
        { "size", juce::jlimit (0, 2, (int) proc.apvts.state.getProperty ("uiSize", 1)) },
        { "options", object ({ { "fps", settings.getInt ("ui2.fps", 60) },
                               { "quality", settings.getInt ("ui2.quality", 1) },
                               { "bot", settings.getInt ("ui2.bot", 1) },
                               { "gfx", settings.getInt ("ui2.gfx", 2) } }) } });
}

juce::var Bridge::buildFrame() const
{
    const auto& l = proc.getLoudness();
    juce::Array<juce::var> peaks, reduction;
    peaks.add (r2 (l.getChannelPeakDb (0)));
    peaks.add (r2 (l.getChannelPeakDb (1)));
    // how much each stage is turning down right now, in dB, as positive numbers
    reduction.add (r2 (std::abs (proc.getCompressor().getGainReductionDb())));
    reduction.add (r2 (std::abs (proc.getDeEsser().getGainReductionDb())));
    reduction.add (r2 (std::abs (proc.getMaximizer().getGainReductionDb())));
    const float truePeak = l.getTruePeakCurrent();

    auto* o = new juce::DynamicObject();
    o->setProperty ("t", (double) juce::Time::getMillisecondCounter());
    o->setProperty ("pk", peaks);
    o->setProperty ("mo", r2 (l.getMomentary()));
    o->setProperty ("st", r2 (l.getShortTerm()));
    o->setProperty ("tp", r2 (truePeak));
    o->setProperty ("clip", truePeak >= -0.05f);
    o->setProperty ("gr", reduction);
    o->setProperty ("play", proc.isHostPlaying());
    o->setProperty ("bpm", r2 (proc.getHostBpm()));
    o->setProperty ("bpmKnown", proc.hasHostTempo());
    o->setProperty ("beats", proc.hasHostBeats() ? juce::var (std::round (proc.getHostBeats() * 1000.0) / 1000.0) : juce::var());
    o->setProperty ("secs", r2 (proc.getHostSeconds()));
    o->setProperty ("note", r2 (proc.getTuner().getDetectedNote()));
    o->setProperty ("sound", l.isActive());
    // draw at full rate only in the window being used, and only while this program is the one in front
    o->setProperty ("lead", isLead());
    o->setProperty ("fg", juce::Process::isForegroundProcess());
    return juce::var (o);
}

juce::var Bridge::buildEq (juce::uint64* hashOut) const
{
    const double fs = proc.getSampleRate() > 0.0 ? proc.getSampleRate() : 48000.0;
    const bool on = proc.getParam (ids::eqEnabled) > 0.5f;
    juce::Array<juce::var> bands, curve;
    std::array<float, kCurvePoints> sum {}, reachSum {};
    bool anyDynamic = false;
    juce::uint64 hash = on ? 1469598103934665603ull : 1099511628211ull;
    auto mix = [&hash] (float v) { juce::uint32 bits = 0; std::memcpy (&bits, &v, sizeof (bits)); hash = (hash ^ bits) * 1099511628211ull; };
    mix ((float) fs);

    for (int b = 0; b < kNumEQBands; ++b)
    {
        const auto s = proc.getBandSettings (b);
        mix (s.enabled ? 1.0f : 0.0f); mix ((float) (int) s.type); mix (s.freqHz); mix (s.gainDb); mix (s.q); mix ((float) s.slope); mix (s.dynamic ? 1.0f : 0.0f); mix (s.rangeDb); mix (s.thresholdDb);
        bands.add (object ({ { "on", s.enabled }, { "type", (int) s.type }, { "f", r2 (s.freqHz) }, { "g", r2 (s.gainDb) }, { "q", r2 (s.q) }, { "dyn", s.dynamic },
                             { "range", r2 (s.dynamic ? s.rangeDb : 0.0f) }, { "thr", r2 (s.thresholdDb) } }));
        if (! s.enabled) continue;
        // a dynamic band has no fixed gain: it moves by up to its range while the sound is over its threshold. A
        // second curve shows the EQ with every dynamic band at the end of its travel, so a dynamic cut can be seen.
        {
            auto full = s;
            if (s.dynamic && std::abs (s.rangeDb) > 0.05f) { full.gainDb = s.gainDb + s.rangeDb; anyDynamic = true; }
            std::array<BiquadCoeffs, EQEngine::kMaxStages> fullStages {};
            const int fn = EQEngine::computeStages (full, fs, fullStages);
            for (int i = 0; i < kCurvePoints; ++i)
                for (int k = 0; k < fn; ++k) reachSum[(size_t) i] += EQEngine::magnitudeDb (fullStages[(size_t) k], curveHz (i), fs);
        }
        // the engine's own filter design and its own magnitude maths: the curve drawn is the curve applied
        std::array<BiquadCoeffs, EQEngine::kMaxStages> stages {};
        const int n = EQEngine::computeStages (s, fs, stages);
        for (int i = 0; i < kCurvePoints; ++i)
            for (int k = 0; k < n; ++k) sum[(size_t) i] += EQEngine::magnitudeDb (stages[(size_t) k], curveHz (i), fs);
    }
    if (hashOut != nullptr) *hashOut = hash;
    for (float v : sum) curve.add (r2 (juce::jlimit (-48.0f, 36.0f, v)));
    auto* o = new juce::DynamicObject();
    o->setProperty ("on", on); o->setProperty ("fs", fs); o->setProperty ("bands", bands); o->setProperty ("curve", curve);
    if (anyDynamic)
    {
        juce::Array<juce::var> reach;
        for (float v : reachSum) reach.add (r2 (juce::jlimit (-48.0f, 36.0f, v)));
        o->setProperty ("reach", reach);
    }
    return o;
}

void Bridge::tellPresets (const juce::String& action, const juce::String& text, bool ok)
{
    auto* o = new juce::DynamicObject();
    o->setProperty ("action", action); o->setProperty ("ok", ok); o->setProperty ("text", text);
    o->setProperty ("list", buildPresets());
    if (emit) emit (ev::presets, juce::var (o));
}

juce::var Bridge::buildMastering() const
{
    auto lines = [this] (const char* part) { juce::Array<juce::var> a; for (auto& l : proc.masterText (part)) a.add (l); return juce::var (a); };
    auto* o = new juce::DynamicObject();
    o->setProperty ("master", proc.isMasterInstance());
    o->setProperty ("stage", (int) proc.getMasterStage());                 // 0 idle, 1 listening, 2 settling, 3 checking, 4 done
    o->setProperty ("reference", proc.isReferencePass());
    o->setProperty ("referenceName", proc.getMasterReferenceName());
    o->setProperty ("seconds", r2 (proc.masteringSeconds()));
    o->setProperty ("need", (double) MUProcessor::kMasterMinSeconds);
    o->setProperty ("check", (double) MUProcessor::kMasterCheckSeconds);
    o->setProperty ("canUndo", proc.canUndoMaster());
    o->setProperty ("measured", proc.hasMixFacts());
    o->setProperty ("compare", proc.getMasterCompare());
    o->setProperty ("detected", lines ("detected")); o->setProperty ("processing", lines ("processing")); o->setProperty ("left", lines ("left"));
    o->setProperty ("notes", lines ("notes")); o->setProperty ("report", lines ("report"));
    return o;
}

juce::var Bridge::buildStutter() const
{
    auto& st = proc.getStutter();
    const auto& s = st.settings();
    juce::Array<juce::var> wave, found;
    const bool have = st.hasCapture();
    if (have) for (const float v : st.overview (160)) wave.add (r3 (v));
    if (have) for (auto& f : st.slices()) found.add (object ({ { "start", r3 ((float) f.start) }, { "length", r3 ((float) f.length) } }));
    const auto chosen = st.chosen();
    return object ({
        { "capturing", st.isCapturing() }, { "waiting", proc.isStutterWaiting() }, { "seconds", r2 ((float) st.capturedSeconds()) }, { "max", Stutter::kMaxCaptureSeconds },
        { "have", have }, { "slice", st.hasSlice() }, { "placed", st.isPlaced() }, { "wave", wave }, { "found", found },
        { "chosen", object ({ { "start", r3 ((float) chosen.start) }, { "length", r3 ((float) chosen.length) } }) },
        { "songAt", r2 ((float) st.sliceSongStart()) }, { "runSeconds", r3 ((float) st.clipSeconds()) }, { "hits", st.runHits() }, { "bpm", r2 ((float) proc.getHostBpm()) },
        { "settings", object ({ { "on", s.on }, { "repeats", s.repeats }, { "step", s.stepBeats }, { "gate", r2 (s.gate) }, { "fade", r2 (s.fadeIn) }, { "speed", r2 (s.speedUp) },
                                { "pitch", r2 (s.pitchRise) }, { "spread", r2 (s.spread) }, { "reverse", s.reverse }, { "level", r2 (s.levelDb) } }) } });
}

juce::var Bridge::buildSession() const
{
    juce::Array<juce::var> list;
    const auto names = roleNames();
    for (auto& t : proc.getBus().collectTracks())
        list.add (object ({ { "slot", t.slot }, { "name", t.name }, { "role", names[juce::jlimit (0, names.size() - 1, (int) t.role)] }, { "master", t.role == Role::Master },
                            { "lufs", r2 (t.shortLufs) }, { "trim", r2 (t.trimDb) }, { "playing", t.playing }, { "me", t.slot == proc.getSlot() } }));
    return object ({ { "tracks", list } });
}

juce::var Bridge::buildSpec() const
{
    // The analyser's 320 display points, gathered onto the same 96-point grid as the EQ curve (loudest in each cell).
    auto gather = [] (const SpectrumAnalyzer& a)
    {
        const auto& db = a.getDisplayDb();
        std::array<float, kSpecPoints> out;
        out.fill (-200.0f);
        const float span = std::log (1000.0f);
        for (int i = 0; i < SpectrumAnalyzer::kDisplayPoints; ++i)
        {
            const float hz = a.displayPointHz (i);
            if (hz < 20.0f || hz > 20000.0f) continue;
            const int cell = juce::jlimit (0, kSpecPoints - 1, juce::roundToInt (std::log (hz / 20.0f) / span * (float) (kSpecPoints - 1)));
            out[(size_t) cell] = juce::jmax (out[(size_t) cell], db[(size_t) i]);
        }
        // cells no display point fell into take their neighbour's value
        for (int i = 1; i < kSpecPoints; ++i) if (out[(size_t) i] < -190.0f) out[(size_t) i] = out[(size_t) i - 1];
        for (int i = kSpecPoints - 2; i >= 0; --i) if (out[(size_t) i] < -190.0f) out[(size_t) i] = out[(size_t) i + 1];
        juce::Array<juce::var> list;
        for (float v : out) list.add (std::round ((double) juce::jlimit (-120.0f, 20.0f, v) * 2.0) / 2.0);
        return list;
    };
    // how far each dynamic EQ band is moving at this moment, so the page can show it working
    juce::Array<juce::var> moving;
    for (int b = 0; b < kNumEQBands; ++b) moving.add (r2 (proc.getEQ().getBandDynamicOffsetDb (b)));
    return object ({ { "pre", gather (proc.getPreSpectrum()) }, { "post", gather (proc.getSpectrum()) }, { "dyn", moving } });
}

void Bridge::sendDyn()
{
    // the compressor writes a point every 10 ms; send the ones that are new (all that fit on the scope, the first time)
    const auto& comp = proc.getCompressor();
    const auto& levels = comp.levelHistory();
    const auto& reductions = comp.reductionHistory();
    const unsigned int total = levels.pushed();
    int fresh = dynPrimed ? (int) juce::jmin ((unsigned int) 64, total - dynSeen) : juce::jmin (300, Compressor::kHistory - 2);
    dynSeen = total; dynPrimed = true;
    juce::Array<juce::var> lv, gr;
    for (int age = fresh - 1; age >= 0; --age)
    {
        lv.add (std::round ((double) juce::jlimit (-100.0f, 12.0f, levels.get (age)) * 10.0) / 10.0);
        gr.add (std::round ((double) std::abs (reductions.get (age)) * 10.0) / 10.0);
    }
    emit (ev::dyn, object ({ { "lv", lv }, { "gr", gr },
                             { "in", r2 (comp.getInputDb()) }, { "out", r2 (comp.getOutputDb()) },
                             { "comp", r2 (std::abs (comp.getGainReductionDb())) },
                             { "gate", r2 (std::abs (proc.getGate().getGainReductionDb())) },
                             { "ds", r2 (std::abs (proc.getDeEsser().getGainReductionDb())) },
                             { "ess", r2 (proc.getDeEsser().getLoudestEssDb()) } }));
}

juce::var Bridge::buildPresets() const
{
    juce::Array<juce::var> chains, sounds, tools, mine;
    const auto& cp = chainPresets();
    for (int i = 0; i < (int) cp.size(); ++i)
        chains.add (object ({ { "i", i }, { "category", cp[(size_t) i].category }, { "name", cp[(size_t) i].name }, { "about", cp[(size_t) i].blurb }, { "role", roleNames()[(int) cp[(size_t) i].role] } }));
    const auto& sp = soundPresets();
    for (int i = 0; i < (int) sp.size(); ++i) sounds.add (object ({ { "i", i }, { "name", sp[(size_t) i].name }, { "about", sp[(size_t) i].blurb } }));
    std::vector<FxModule> modules { tuneModule() };
    for (auto& m : fxModules()) modules.push_back (m);
    juce::StringArray scopes { "chain" };
    for (auto& m : modules)
    {
        scopes.add (m.id);
        juce::Array<juce::var> list;
        for (int i : modulePresetsFor (m.id)) list.add (object ({ { "i", i }, { "name", modulePresets()[(size_t) i].name }, { "about", modulePresets()[(size_t) i].blurb } }));
        tools.add (object ({ { "id", m.id }, { "name", m.name }, { "about", m.blurb }, { "loaded", proc.getModulePresetName (m.id) }, { "presets", list } }));
    }
    for (auto& scope : scopes)
        for (auto& u : UserPresets::list (scope))
            mine.add (object ({ { "scope", scope }, { "name", u.name }, { "about", u.note } }));
    return object ({ { "chains", chains }, { "sounds", sounds }, { "tools", tools }, { "mine", mine },
                     { "loaded", proc.scopePresetName ("chain") }, { "edited", proc.presetEdited ("chain") }, { "sound", proc.getSoundName() } });
}

bool Bridge::handlePresets (const juce::var& message)
{
    const auto action = message["action"].toString();
    const auto kind = message["kind"].toString();
    const auto scope = message["scope"].isString() ? message["scope"].toString() : juce::String ("chain");
    const auto name = message["name"].toString().substring (0, 80);
    juce::String text;
    bool ok = true;
    auto index = [&message] (int count) { return isNumber (message["index"]) && (int) message["index"] >= 0 && (int) message["index"] < count ? (int) message["index"] : -1; };

    if (action == "list") {}
    else if (action == "apply")
    {
        // loading a preset is one step of undo, like anything else that changes many controls at once
        const auto before = proc.commands.capture();
        juce::String title;
        if (kind == "chain")       { const int i = index ((int) chainPresets().size());  if (i < 0) return refuse ("presets", "no such preset"); text = proc.applyChainPreset (i);  title = "Preset: " + chainPresets()[(size_t) i].name; }
        else if (kind == "sound")  { const int i = index ((int) soundPresets().size());  if (i < 0) return refuse ("presets", "no such sound");  text = proc.applySound (i);        title = "Sound: " + soundPresets()[(size_t) i].name; }
        else if (kind == "tool")   { const int i = index ((int) modulePresets().size()); if (i < 0) return refuse ("presets", "no such preset"); text = proc.applyModulePreset (i); title = "Preset: " + modulePresets()[(size_t) i].name; }
        else if (kind == "mine")   { text = proc.loadUserPreset (scope, name); title = "Preset: " + name; }
        else return refuse ("presets", "unknown kind of preset");
        proc.commands.record (before, title);
    }
    else if (action == "save")   text = proc.saveUserPreset (scope, name, (bool) message["replace"], &ok);
    else if (action == "delete") text = proc.deleteUserPreset (scope, name);
    else if (action == "rename") text = proc.renameUserPreset (scope, name, message["to"].toString().substring (0, 80));
    else if (action == "import")
    {
        // the system's own file window: the page never sees a path, only what the plugin says happened
        juce::WeakReference<Bridge> safe (this);
        chooser = std::make_unique<juce::FileChooser> ("Choose a preset file", juce::File::getSpecialLocation (juce::File::userDesktopDirectory), juce::String ("*") + UserPresets::kExtension);
        chooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles, [safe] (const juce::FileChooser& c)
        {
            if (safe != nullptr && c.getResult() != juce::File()) safe->tellPresets ("import", safe->proc.importUserPreset (c.getResult(), true), true);
        });
        return true;
    }
    else if (action == "export")
    {
        UserPreset preset;
        if (! UserPresets::find (scope, name, preset)) { text = "That preset is no longer in your presets folder."; ok = false; }
        else
        {
            juce::WeakReference<Bridge> safe (this);
            chooser = std::make_unique<juce::FileChooser> ("Export the preset", juce::File::getSpecialLocation (juce::File::userDesktopDirectory).getChildFile (preset.name + UserPresets::kExtension),
                                                           juce::String ("*") + UserPresets::kExtension);
            chooser->launchAsync (juce::FileBrowserComponent::saveMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::warnAboutOverwriting, [safe, preset] (const juce::FileChooser& c)
            {
                if (safe == nullptr || c.getResult() == juce::File()) return;
                const auto done = UserPresets::exportTo (preset, c.getResult());
                safe->tellPresets ("export", done.wasOk() ? "Exported \"" + preset.name + "\". Anyone with the plugin can load that file with Import." : done.getErrorMessage(), done.wasOk());
            });
            return true;
        }
    }
    else if (action == "folder")
    {
        auto folder = UserPresets::folder().getChildFile (scope);
        folder.createDirectory();
        folder.revealToUser();
        text = "Your presets folder is open.";
    }
    else return refuse ("presets", "unknown presets action");

    auto* o = new juce::DynamicObject();
    o->setProperty ("action", action); o->setProperty ("ok", ok); o->setProperty ("text", text);
    if (message.hasProperty ("ref")) o->setProperty ("ref", message["ref"]);
    o->setProperty ("list", buildPresets());
    if (emit) emit (ev::presets, juce::var (o));
    lastState.clear();
    return true;
}

juce::var Bridge::buildPractice (bool withPicture) const
{
    auto& booth = proc.getBooth();
    const auto s = booth.getSettings();
    auto* o = new juce::DynamicObject();
    o->setProperty ("armed", booth.isArmed());
    o->setProperty ("playing", booth.isPlaying());
    o->setProperty ("source", booth.source());
    o->setProperty ("head", r2 (booth.playhead() * 100.0) / 100.0);
    o->setProperty ("gr", r2 (booth.reductionDb()));
    o->setProperty ("capture", r2 (booth.captureProgress()));
    o->setProperty ("captured", booth.captureDone());
    o->setProperty ("seconds", booth.sampleRate() > 0.0 ? r2 ((double) booth.loopSamples() / booth.sampleRate()) : 0.0);
    if (! withPicture) return o;

    o->setProperty ("peakDb", r2 (booth.loopPeakDb()));
    o->setProperty ("settings", object ({ { "tool", s.tool }, { "bypass", s.bypass }, { "threshold", s.threshold }, { "ratio", s.ratio }, { "attack", s.attackMs }, { "release", s.releaseMs }, { "makeup", s.makeupDb },
                                          { "eqType", s.eqType }, { "eqFreq", s.eqFreq }, { "eqGain", s.eqGain }, { "eqQ", s.eqQ }, { "eqSolo", s.eqSolo },
                                          { "rvType", s.rvType }, { "rvDecay", s.rvDecay }, { "rvMix", s.rvMix }, { "rvPre", s.rvPreMs }, { "rvSize", s.rvSize } }));
    const auto pic = booth.picture();
    auto list = [] (const std::vector<float>& v, double scale) { juce::Array<juce::var> a; for (float x : v) a.add (std::round ((double) x * scale) / scale); return a; };
    o->setProperty ("picture", object ({ { "before", list (pic.before, 1000.0) }, { "after", list (pic.after, 1000.0) }, { "reduction", list (pic.reductionDb, 10.0) },
                                         { "curve", list (pic.curveDb, 10.0) }, { "spectrum", list (pic.spectrumDb, 10.0) }, { "decay", list (pic.decayDb, 10.0) },
                                         { "tailSeconds", r2 (pic.tailSeconds) }, { "rt60", r2 (pic.rt60) },
                                         { "maxReduction", r2 (pic.maxReductionDb) }, { "avgReduction", r2 (pic.averageReductionDb) },
                                         { "peakBefore", r2 (pic.peakBeforeDb) }, { "peakAfter", r2 (pic.peakAfterDb) },
                                         { "loudBefore", r2 (pic.loudBeforeDb) }, { "loudAfter", r2 (pic.loudAfterDb) },
                                         { "crestBefore", r2 (pic.crestBeforeDb) }, { "crestAfter", r2 (pic.crestAfterDb) },
                                         { "spreadBefore", r2 (pic.spreadBeforeDb) }, { "spreadAfter", r2 (pic.spreadAfterDb) } }));
    return o;
}

bool Bridge::handlePractice (const juce::var& message)
{
    auto& booth = proc.getBooth();
    const auto action = message["action"].toString();
    bool picture = true;
    if (action == "open")
    {
        if (! booth.arm()) return refuse ("practice", "the audio engine has not started yet");
    }
    else if (action == "close") { booth.play (false); booth.release(); picture = false; }
    else if (! booth.isArmed()) return refuse ("practice", "the practice booth is not open");
    else if (action == "example")
    {
        static const juce::StringArray names { "drums", "voice", "noise", "clap" };
        const auto name = message["name"].toString();
        if (! names.contains (name)) return refuse ("practice", "unknown example");
        booth.loadExample (name, isNumber (message["ring"]) ? juce::jlimit (0.0f, 12000.0f, (float) (double) message["ring"]) : 0.0f);
    }
    else if (action == "capture") { booth.startCapture(); picture = false; }
    else if (action == "play") { booth.play ((bool) message["on"]); picture = false; }
    else if (action == "set")
    {
        // the booth's own settings: none of these is a parameter of the plugin, and nothing here can reach one
        auto s = booth.getSettings();
        auto num = [&message] (const char* key, float& into) { if (isNumber (message[key]) && std::isfinite ((double) message[key])) into = (float) (double) message[key]; };
        auto whole = [&message] (const char* key, int& into) { if (isNumber (message[key])) into = (int) message[key]; };
        auto flag = [&message] (const char* key, bool& into) { if (message[key].isBool()) into = (bool) message[key]; };
        whole ("tool", s.tool); flag ("bypass", s.bypass);
        num ("threshold", s.threshold); num ("ratio", s.ratio); num ("attack", s.attackMs); num ("release", s.releaseMs); num ("makeup", s.makeupDb);
        whole ("eqType", s.eqType); num ("eqFreq", s.eqFreq); num ("eqGain", s.eqGain); num ("eqQ", s.eqQ); flag ("eqSolo", s.eqSolo);
        whole ("rvType", s.rvType); num ("rvDecay", s.rvDecay); num ("rvMix", s.rvMix); num ("rvPre", s.rvPreMs); num ("rvSize", s.rvSize);
        booth.setSettings (s);
        picture = ! (message["picture"].isBool() && ! (bool) message["picture"]);
    }
    else if (action != "picture") return refuse ("practice", "unknown practice action");
    auto state = buildPractice (picture);
    if (message.hasProperty ("ref")) state.getDynamicObject()->setProperty ("ref", message["ref"]);
    if (emit) emit (ev::practice, state);
    return true;
}

juce::var Bridge::buildState() const
{
    const auto ai = proc.getAI().getStatus();
    juce::StringArray done;
    done.addTokens (proc.getSettings().get ("lessonsDoneIds"), ",", "");
    done.removeEmptyStrings();
    return object ({
        { "role", roleSlug (proc.getEffectiveRole()) },
        { "roleName", roleNames()[(int) proc.getEffectiveRole()] },
        { "master", proc.isMasterInstance() },
        { "bypass", proc.getParam (ids::bypass) > 0.5f },
        { "preset", proc.getCurrentPresetName() },
        { "sound", proc.getSoundName() },
        { "finish", (int) proc.getFinishStage() },
        { "mastering", (int) proc.getMasterStage() },
        { "listening", proc.isListening() },
        { "tutorReady", ai.available },
        { "tutorBusy", ai.busy },
        { "tutorAnswers", ai.answerId },
        { "lessonsDone", done.size() },
        { "update", object ({ { "phase", (int) proc.getUpdater().getState().phase },
                              { "build", proc.getUpdater().getState().latest.build },
                              { "version", proc.getUpdater().getState().latest.version },
                              { "message", proc.getUpdater().getState().message },
                              { "notes", proc.getUpdater().getState().latest.notes.substring (0, 1200) },
                              { "percent", juce::roundToInt (proc.getUpdater().getState().progress * 100.0f) } }) },
        { "engine", proc.getEngineVersion() },
        { "engineNewest", kEngineNewest },
        { "tutor", object ({ { "setup", (int) ai.setup }, { "model", ai.model }, { "progress", juce::roundToInt (ai.progress * 100.0f) }, { "message", ai.setupMessage },
                             { "offer", ai.offerName }, { "offerMb", (int) (ai.offerBytes / 1000000) }, { "builtIn", ai.builtIn } }) },
        { "edited", proc.presetEdited ("chain") },
        { "canUndo", proc.commands.canUndo() }, { "canRedo", proc.commands.canRedo() },
        { "ab", proc.getABSlot() },
        { "track", proc.getDisplayName() },
        { "instances", proc.getBus().getNumInstances() } });
}
}
