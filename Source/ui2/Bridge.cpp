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
    if (paused) endAllGestures();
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

    sinceSpec += dt;
    if (sinceSpec >= 1.0 / 15.0) { sinceSpec = 0.0; emit (ev::spec, buildSpec()); }

    sinceEq += dt;
    if (sinceEq >= 1.0 / 30.0)
    {
        sinceEq = 0.0;
        juce::uint64 hash = 0;
        auto eq = buildEq (&hash);
        if (hash != lastEqHash) { lastEqHash = hash; emit (ev::eq, eq); }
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
    std::array<float, kCurvePoints> sum {};
    juce::uint64 hash = on ? 1469598103934665603ull : 1099511628211ull;
    auto mix = [&hash] (float v) { juce::uint32 bits = 0; std::memcpy (&bits, &v, sizeof (bits)); hash = (hash ^ bits) * 1099511628211ull; };
    mix ((float) fs);

    for (int b = 0; b < kNumEQBands; ++b)
    {
        const auto s = proc.getBandSettings (b);
        mix (s.enabled ? 1.0f : 0.0f); mix ((float) (int) s.type); mix (s.freqHz); mix (s.gainDb); mix (s.q); mix ((float) s.slope); mix (s.dynamic ? 1.0f : 0.0f);
        bands.add (object ({ { "on", s.enabled }, { "type", (int) s.type }, { "f", r2 (s.freqHz) }, { "g", r2 (s.gainDb) }, { "q", r2 (s.q) }, { "dyn", s.dynamic } }));
        if (! s.enabled) continue;
        // the engine's own filter design and its own magnitude maths: the curve drawn is the curve applied
        std::array<BiquadCoeffs, EQEngine::kMaxStages> stages {};
        const int n = EQEngine::computeStages (s, fs, stages);
        for (int i = 0; i < kCurvePoints; ++i)
            for (int k = 0; k < n; ++k) sum[(size_t) i] += EQEngine::magnitudeDb (stages[(size_t) k], curveHz (i), fs);
    }
    if (hashOut != nullptr) *hashOut = hash;
    for (float v : sum) curve.add (r2 (juce::jlimit (-48.0f, 36.0f, v)));
    return object ({ { "on", on }, { "fs", fs }, { "bands", bands }, { "curve", curve } });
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
    return object ({ { "pre", gather (proc.getPreSpectrum()) }, { "post", gather (proc.getSpectrum()) } });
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
        { "track", proc.getDisplayName() },
        { "instances", proc.getBus().getNumInstances() } });
}
}
