#include "CommandCenter.h"

namespace mu::cmd
{
namespace
{
    constexpr int kBands = 8, kMaxPending = 8, kMaxUndo = 64, kMaxCommandsPerRequest = 24;
}

CommandCenter::CommandCenter (juce::AudioProcessorValueTreeState& state) : apvts (state)
{
    // The whole of what can be asked for. An argument's range, unit and choices are not written here: they are
    // read from the parameter it names, so they can never disagree with the plugin.
    commands = {
        { "eq.band", "EQ band", "Change one of the eight EQ bands. Bands are numbered 1 to 8.", true,
          { { "on", "On", "use this band" }, { "type", "Type", "the band's shape" }, { "freq", "Freq", "centre or corner frequency" }, { "gain", "Gain", "boost or cut" },
            { "q", "Q", "width: higher is narrower" }, { "dynamic", "Dyn", "let the band move with the level" }, { "threshold", "Thr", "level where a dynamic band starts to move" },
            { "range", "Range", "how far a dynamic band moves" } } },
        { "eq.set", "EQ", "Switch the whole EQ on or off, or its automatic level matching.", false,
          { { "on", "eqEnabled", "the EQ as a whole" }, { "autoGain", "eqAutoGain", "keep the level the same as the EQ changes" } } },
        { "gate.set", "Gate", "The noise gate: closes when the voice stops.", false,
          { { "on", "gateOn", "" }, { "threshold", "gateThreshold", "level below which it closes" }, { "range", "gateRange", "how far it closes" },
            { "attack", "gateAttack", "" }, { "release", "gateRelease", "" }, { "hold", "gateHold", "" } } },
        { "comp.set", "Compressor", "The compressor: evens out the level.", false,
          { { "on", "compEnabled", "" }, { "threshold", "compThreshold", "level above which it works" }, { "ratio", "compRatio", "how firmly" }, { "attack", "compAttack", "" },
            { "release", "compRelease", "" }, { "knee", "compKnee", "" }, { "makeup", "compMakeup", "gain added afterwards" }, { "autoMakeup", "compAutoMakeup", "" },
            { "mix", "compMix", "parallel blend" }, { "style", "compStyle", "its character" }, { "sidechainHp", "compScHp", "ignore lows when deciding" } } },
        { "deess.set", "De-esser", "Turns down harsh S sounds.", false,
          { { "on", "dsOn", "" }, { "freq", "dsFreq", "where the esses are" }, { "threshold", "dsThreshold", "" }, { "range", "dsRange", "the most it takes off" }, { "mode", "dsMode", "" } } },
        { "sat.set", "Saturation", "Adds harmonics: warmth, grit or drive.", false,
          { { "on", "satOn", "" }, { "drive", "satDrive", "how hard" }, { "mix", "satMix", "" }, { "type", "satType", "" } } },
        { "tune.set", "Pitch correction", "Pulls the voice onto the notes of a key.", false,
          { { "on", "tuneOn", "" }, { "key", "tuneKey", "" }, { "scale", "tuneScale", "" }, { "speed", "tuneSpeed", "0 is the hard-tune sound, higher is more natural" }, { "amount", "tuneAmount", "" },
            { "vibrato", "tuneVibrato", "how much of the singer's vibrato is kept" }, { "hold", "tuneHold", "" }, { "formant", "tuneFormant", "the size of the voice" }, { "flex", "tuneFlex", "" },
            { "humanise", "tuneHumanise", "" }, { "slides", "tuneSlides", "leave slides between notes alone" } } },
        { "doubler.set", "Doubler", "Adds doubles of the voice either side.", false,
          { { "on", "dblOn", "" }, { "mix", "dblMix", "" }, { "detune", "dblDetune", "" }, { "timing", "dblTiming", "" }, { "width", "dblWidth", "" }, { "voices", "dblVoices", "" } } },
        { "reverb.set", "Reverb", "The space around the voice.", false,
          { { "on", "rvOn", "" }, { "mix", "rvMix", "" }, { "type", "rvType", "the kind of space" }, { "auto", "rvAuto", "take the timing from the song's tempo" }, { "length", "rvLength", "" },
            { "decay", "rvDecay", "" }, { "predelay", "rvPre", "" }, { "tone", "rvTone", "" }, { "duck", "rvDuck", "step back while the voice is singing" }, { "lowCut", "rvLowCut", "" },
            { "width", "rvWidth", "" }, { "size", "rvSize", "" } } },
        { "echo.set", "Echo", "Repeats of the voice.", false,
          { { "on", "dlOn", "" }, { "mix", "dlMix", "" }, { "sync", "dlSync", "take the time from the song's tempo" }, { "note", "dlNote", "" }, { "time", "dlTime", "" }, { "feedback", "dlFeedback", "" },
            { "tone", "dlTone", "" }, { "width", "dlWidth", "" }, { "duck", "dlDuck", "" }, { "style", "dlStyle", "" }, { "pattern", "dlPattern", "" } } },
        { "smooth.set", "Smooth", "Tames resonances that jump out on some notes.", false,
          { { "on", "smOn", "" }, { "depth", "smDepth", "how much it takes off" }, { "focus", "smFocus", "" }, { "speed", "smSpeed", "" } } },
        { "rider.set", "Rider", "Rides the level like a hand on a fader, before the compressor.", false,
          { { "on", "riderOn", "" }, { "target", "riderTarget", "the level it holds the voice at" }, { "range", "riderRange", "how far it may move" }, { "speed", "riderSpeed", "" } } },
        { "tame.set", "Peak tamer", "Holds the loudest syllables.", false, { { "on", "tameOn", "" }, { "amount", "tameAmount", "" } } },
        { "stereo.set", "Stereo", "Width, and keeping the bass in the middle.", false,
          { { "width", "stWidth", "100 is as recorded" }, { "monoBass", "stMonoBass", "" }, { "monoFreq", "stMonoFreq", "" } } },
        { "harmony.set", "Harmony", "Extra voices singing with the lead.", false,
          { { "on", "hmOn", "" }, { "voicing", "hmVoicing", "which harmony" }, { "mix", "hmMix", "" }, { "width", "hmWidth", "" }, { "humanise", "hmHumanise", "" } } },
        { "shift.set", "Shift", "Moves the voice up or down.", false,
          { { "on", "psOn", "" }, { "semitones", "psSemis", "" }, { "character", "psCharacter", "" }, { "mix", "psMix", "" } } },
        { "phone.set", "Phone", "The voice through a telephone, megaphone or radio.", false,
          { { "on", "phOn", "" }, { "mode", "phMode", "" }, { "amount", "phAmount", "" }, { "tone", "phTone", "" }, { "drive", "phDrive", "" } } },
        { "lofi.set", "Lo-fi", "Old-machine sound: crush, wobble, wear.", false,
          { { "on", "lfOn", "" }, { "crush", "lfCrush", "" }, { "wobble", "lfWobble", "" }, { "drive", "lfDrive", "" }, { "tone", "lfTone", "" }, { "mix", "lfMix", "" } } },
        { "motion.set", "Motion", "Chorus, flanger, phaser and other movement.", false,
          { { "on", "mdOn", "" }, { "type", "mdType", "" }, { "rate", "mdRate", "" }, { "depth", "mdDepth", "" }, { "mix", "mdMix", "" } } },
        { "chop.set", "Chop", "Cuts the sound in time with the song.", false,
          { { "on", "chOn", "" }, { "rate", "chRate", "" }, { "depth", "chDepth", "" }, { "shape", "chShape", "" } } },
                { "output.set", "Output", "The level leaving the plugin.", false, { { "gain", "outputGain", "" } } },
        { "plugin.bypass", "Bypass", "Switch all processing off or on.", false, { { "on", "bypass", "true = bypassed" } } },
    };
    for (auto& c : commands)
        for (auto& a : c.args)
            for (int b = 0; b < (c.banded ? kBands : 1); ++b)
                if (param (c, a, b) == nullptr) missing.addIfNotAlreadyThere (c.id + "." + a.name);
}

juce::RangedAudioParameter* CommandCenter::param (const Command& c, const Arg& a, int band) const
{
    return apvts.getParameter (c.banded ? "eqB" + juce::String (band) + a.paramSuffix : a.paramSuffix);
}

juce::var CommandCenter::describe (juce::RangedAudioParameter& p)
{
    auto* o = new juce::DynamicObject();
    if (dynamic_cast<juce::AudioParameterBool*> (&p) != nullptr) o->setProperty ("type", "bool");
    else if (auto* ch = dynamic_cast<juce::AudioParameterChoice*> (&p))
    {
        o->setProperty ("type", "choice");
        juce::Array<juce::var> names; for (auto& n : ch->choices) names.add (n);
        o->setProperty ("choices", names);
    }
    else
    {
        const auto r = p.getNormalisableRange();
        o->setProperty ("type", dynamic_cast<juce::AudioParameterInt*> (&p) != nullptr ? "whole number" : "number");
        o->setProperty ("min", r.start); o->setProperty ("max", r.end);
        if (p.getLabel().isNotEmpty()) o->setProperty ("unit", p.getLabel());
    }
    o->setProperty ("now", p.getCurrentValueAsText());
    return o;
}

juce::var CommandCenter::catalogue() const
{
    juce::Array<juce::var> list;
    for (auto& c : commands)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("do", c.id); o->setProperty ("title", c.title); o->setProperty ("about", c.about);
        auto* args = new juce::DynamicObject();
        if (c.banded)
        {
            auto* b = new juce::DynamicObject();
            b->setProperty ("type", "whole number"); b->setProperty ("min", 1); b->setProperty ("max", kBands); b->setProperty ("required", true);
            args->setProperty ("band", b);
        }
        for (auto& a : c.args)
            if (auto* p = param (c, a, 0))
            {
                auto d = describe (*p);
                if (a.help.isNotEmpty()) d.getDynamicObject()->setProperty ("about", a.help);
                if (c.banded) d.getDynamicObject()->removeProperty ("now");
                args->setProperty (a.name, d);
            }
        o->setProperty ("args", args);
        list.add (o);
    }
    return list;
}

bool CommandCenter::readValue (juce::RangedAudioParameter& p, const juce::var& given, float& out, juce::String& why) const
{
    if (dynamic_cast<juce::AudioParameterBool*> (&p) != nullptr)
    {
        if (given.isBool()) { out = (bool) given ? 1.0f : 0.0f; return true; }
        if (given.isInt() && ((int) given == 0 || (int) given == 1)) { out = (float) (int) given; return true; }
        const auto t = given.toString().trim().toLowerCase();
        if (given.isString() && (t == "on" || t == "true" || t == "yes")) { out = 1.0f; return true; }
        if (given.isString() && (t == "off" || t == "false" || t == "no")) { out = 0.0f; return true; }
        why = "takes on or off"; return false;
    }
    if (auto* ch = dynamic_cast<juce::AudioParameterChoice*> (&p))
    {
        if (given.isString())
        {
            for (int i = 0; i < ch->choices.size(); ++i)
                if (ch->choices[i].equalsIgnoreCase (given.toString().trim())) { out = (float) i; return true; }
            why = "is one of: " + ch->choices.joinIntoString (", "); return false;
        }
        if (given.isInt() && (int) given >= 0 && (int) given < ch->choices.size()) { out = (float) (int) given; return true; }
        why = "is one of: " + ch->choices.joinIntoString (", "); return false;
    }
    if (given.isString())
    {
        // "more", "less", "slightly more", "much less": a step from where the control is now, along the control's
        // own travel (so a step on a frequency or a ratio is the same turn of the knob as on anything else)
        const auto t = " " + given.toString().toLowerCase().trim() + " ";
        const bool more = t.contains (" more ") || t.contains (" up ") || t.contains (" higher "), less = t.contains (" less ") || t.contains (" down ") || t.contains (" lower ");
        if (more != less)
        {
            const float step = (t.contains (" slightly ") || t.contains (" bit ") || t.contains (" little ")) ? 0.05f : (t.contains (" much ") || t.contains (" lot ")) ? 0.2f : 0.1f;
            out = p.convertFrom0to1 (juce::jlimit (0.0f, 1.0f, p.getValue() + (more ? step : -step)));
            return true;
        }
        why = "takes a number, or \"more\" or \"less\""; return false;
    }
    if (! (given.isInt() || given.isInt64() || given.isDouble())) { why = "takes a number"; return false; }
    const double v = (double) given;
    const auto r = p.getNormalisableRange();
    if (! std::isfinite (v) || v < (double) r.start - 1.0e-6 || v > (double) r.end + 1.0e-6)
    {
        const auto unit = p.getLabel().isNotEmpty() ? " " + p.getLabel() : juce::String();
        why = "must be between " + juce::String (r.start, 2) + " and " + juce::String (r.end, 2) + unit; return false;
    }
    out = r.snapToLegalValue ((float) v);
    return true;
}

Plan CommandCenter::plan (const juce::var& request)
{
    // a plan is worked out from how things really are, so anything being auditioned is put back first
    if (heard != 0) preview (heard, false);
    auto result = check (request);
    if (! result.error.isEmpty()) return result;
    result.token = nextToken++;
    pending.push_back (result);
    if ((int) pending.size() > kMaxPending) pending.erase (pending.begin());
    return result;
}

void CommandCenter::put (const Plan& checked) { write (checked.changes, true); }

Plan CommandCenter::check (const juce::var& request) const
{
    Plan result;
    auto refuse = [&result] (const juce::String& why) { result.token = 0; result.changes.clear(); result.summary.clear(); result.error = why; return result; };

    const auto* list = request.getArray();
    if (list == nullptr || list->isEmpty()) return refuse ("A request is a list of commands.");
    if (list->size() > kMaxCommandsPerRequest) return refuse ("Too many commands in one request.");

    juce::HashMap<juce::String, int> seen;       // parameter -> index in changes, so a later command overrides an earlier one
    for (auto& item : *list)
    {
        auto* obj = item.getDynamicObject();
        if (obj == nullptr) return refuse ("Each command is an object with a \"do\" name.");
        const auto id = obj->getProperty ("do").toString();
        const Command* c = nullptr;
        for (auto& k : commands) if (k.id == id) c = &k;
        if (c == nullptr) return refuse ("There is no command called \"" + id.substring (0, 40) + "\".");

        int band = 0;
        if (c->banded)
        {
            const auto b = obj->getProperty ("band");
            if (! b.isInt() || (int) b < 1 || (int) b > kBands) return refuse (c->title + ": band must be a whole number from 1 to " + juce::String (kBands) + ".");
            band = (int) b - 1;
        }
        int used = 0;
        for (auto& prop : obj->getProperties())
        {
            const auto name = prop.name.toString();
            if (name == "do" || (c->banded && name == "band")) continue;
            const Arg* a = nullptr;
            for (auto& k : c->args) if (k.name == name) a = &k;
            if (a == nullptr) return refuse (c->title + " has no setting called \"" + name.substring (0, 40) + "\".");
            auto* p = param (*c, *a, band);
            if (p == nullptr) return refuse (c->title + ": \"" + name + "\" is not available.");
            float to = 0.0f; juce::String why;
            if (! readValue (*p, prop.value, to, why)) return refuse (c->title + ": " + name + " " + why + ".");
            ++used;
            const float from = p->convertFrom0to1 (p->getValue());
            Change ch;
            ch.paramId = p->getParameterID(); ch.label = p->getName (64);
            ch.from = from; ch.to = to;
            ch.fromText = p->getText (p->getValue(), 32); ch.toText = p->getText (p->convertTo0to1 (to), 32);
            if (seen.contains (ch.paramId)) { ch.from = result.changes[(size_t) seen[ch.paramId]].from; ch.fromText = result.changes[(size_t) seen[ch.paramId]].fromText; result.changes[(size_t) seen[ch.paramId]] = ch; }
            else { seen.set (ch.paramId, (int) result.changes.size()); result.changes.push_back (ch); }
        }
        if (used == 0) return refuse (c->title + ": nothing to change was given.");
    }
    // what is already so is not a change
    result.changes.erase (std::remove_if (result.changes.begin(), result.changes.end(), [this] (const Change& ch)
    {
        auto* p = apvts.getParameter (ch.paramId);
        return p == nullptr || std::abs (p->convertTo0to1 (ch.to) - p->convertTo0to1 (ch.from)) < 1.0e-6f;
    }), result.changes.end());
    for (auto& ch : result.changes)
    {
        const auto unit = [this, &ch] { auto* p = apvts.getParameter (ch.paramId); return p != nullptr && p->getLabel().isNotEmpty() && ! ch.toText.containsIgnoreCase (p->getLabel()) ? " " + p->getLabel() : juce::String(); }();
        result.summary.add (ch.label + ": " + ch.fromText + " to " + ch.toText + unit);
    }
    return result;
}

Plan* CommandCenter::find (int token)
{
    for (auto& p : pending) if (p.token == token) return &p;
    return nullptr;
}

void CommandCenter::write (const std::vector<Change>& changes, bool forward)
{
    for (auto& ch : changes)
        if (auto* p = apvts.getParameter (ch.paramId))
        {
            // exactly as a hand on the control: the host sees one gesture and can record it as automation
            p->beginChangeGesture();
            p->setValueNotifyingHost (p->convertTo0to1 (forward ? ch.to : ch.from));
            p->endChangeGesture();
        }
}

bool CommandCenter::preview (int token, bool on)
{
    auto* p = find (token);
    if (p == nullptr) return false;
    if (on)
    {
        if (heard == token) return true;
        if (heard != 0) preview (heard, false);
        write (p->changes, true); heard = token;
    }
    else if (heard == token) { write (p->changes, false); heard = 0; }
    return true;
}

bool CommandCenter::apply (int token)
{
    auto* p = find (token);
    if (p == nullptr) return false;
    if (heard != 0 && heard != token) preview (heard, false);
    write (p->changes, true);
    heard = 0;
    if (! p->changes.empty())
    {
        undoStack.push_back (*p);
        if ((int) undoStack.size() > kMaxUndo) undoStack.erase (undoStack.begin());
        redoStack.clear();
    }
    const int t = token;
    pending.erase (std::remove_if (pending.begin(), pending.end(), [t] (const Plan& q) { return q.token == t; }), pending.end());
    return true;
}

void CommandCenter::discard (int token)
{
    if (heard == token) preview (token, false);
    pending.erase (std::remove_if (pending.begin(), pending.end(), [token] (const Plan& q) { return q.token == token; }), pending.end());
}

std::vector<float> CommandCenter::capture() const
{
    std::vector<float> v;
    const auto& params = apvts.processor.getParameters();
    v.reserve ((size_t) params.size());
    for (auto* p : params) v.push_back (p->getValue());
    return v;
}

Plan CommandCenter::diff (const std::vector<float>& before, const juce::String& title) const
{
    Plan result;
    result.title = title;
    const auto& params = apvts.processor.getParameters();
    for (int i = 0; i < params.size() && i < (int) before.size(); ++i)
    {
        auto* p = dynamic_cast<juce::RangedAudioParameter*> (params[i]);
        if (p == nullptr || std::abs (p->getValue() - before[(size_t) i]) < 1.0e-6f) continue;
        Change ch;
        ch.paramId = p->getParameterID(); ch.label = p->getName (64);
        ch.from = p->convertFrom0to1 (before[(size_t) i]); ch.to = p->convertFrom0to1 (p->getValue());
        ch.fromText = p->getText (before[(size_t) i], 32); ch.toText = p->getText (p->getValue(), 32);
        const auto unit = p->getLabel().isNotEmpty() && ! ch.toText.containsIgnoreCase (p->getLabel()) ? " " + p->getLabel() : juce::String();
        result.summary.add (ch.label + ": " + ch.fromText + " to " + ch.toText + unit);
        result.changes.push_back (ch);
    }
    return result;
}

Plan CommandCenter::adopt (const std::vector<float>& before, const juce::String& title)
{
    // whatever was being auditioned before the action ran is part of "before" as far as the listener is concerned,
    // so it is simply forgotten: the new plan covers everything that now differs
    if (heard != 0) { const int old = heard; heard = 0; pending.erase (std::remove_if (pending.begin(), pending.end(), [old] (const Plan& q) { return q.token == old; }), pending.end()); }
    auto result = diff (before, title);
    if (result.changes.empty()) return result;
    result.token = nextToken++;
    pending.push_back (result);
    if ((int) pending.size() > kMaxPending) pending.erase (pending.begin());
    heard = result.token;
    return result;
}

Plan CommandCenter::record (const std::vector<float>& before, const juce::String& title)
{
    auto result = diff (before, title);
    if (result.changes.empty()) return result;
    result.token = nextToken++;
    undoStack.push_back (result);
    if ((int) undoStack.size() > kMaxUndo) undoStack.erase (undoStack.begin());
    redoStack.clear();
    return result;
}

const Plan* CommandCenter::pendingPlan (int token) const
{
    for (auto& p : pending) if (p.token == token) return &p;
    return nullptr;
}

juce::StringArray CommandCenter::commandIds() const
{
    juce::StringArray ids;
    for (auto& c : commands) ids.add (c.id);
    return ids;
}

juce::String CommandCenter::catalogueText() const
{
    juce::String out;
    for (auto& c : commands)
    {
        juce::StringArray args;
        if (c.banded) args.add ("band 1-8");
        for (auto& a : c.args)
            if (auto* p = param (c, a, 0))
            {
                if (dynamic_cast<juce::AudioParameterBool*> (p) != nullptr) args.add (a.name + " true/false");
                else if (auto* ch = dynamic_cast<juce::AudioParameterChoice*> (p)) args.add (a.name + " [" + ch->choices.joinIntoString ("|") + "]");
                else { const auto r = p->getNormalisableRange(); args.add (a.name + " " + juce::String (r.start, 0) + ".." + juce::String (r.end, 0) + (p->getLabel().isNotEmpty() ? " " + p->getLabel() : juce::String())); }
            }
        out << c.id << " (" << c.title << "): " << args.joinIntoString (", ") << "\n";
    }
    return out;
}

juce::String CommandCenter::settingsText() const
{
    juce::String out;
    for (auto& c : commands)
    {
        if (c.banded || c.id == "plugin.bypass") continue;
        const Arg* power = nullptr;
        for (auto& a : c.args) if (a.name == "on") power = &a;
        bool on = true;
        if (power != nullptr) if (auto* p = param (c, *power, 0)) on = p->getValue() > 0.5f;
        if (! on) { out << c.title << ": off\n"; continue; }
        juce::StringArray bits;
        for (auto& a : c.args)
        {
            if (a.name == "on" || bits.size() >= 5) continue;
            if (auto* p = param (c, a, 0)) bits.add (a.name + " " + p->getCurrentValueAsText() + (p->getLabel().isNotEmpty() && ! p->getCurrentValueAsText().containsIgnoreCase (p->getLabel()) ? " " + p->getLabel() : juce::String()));
        }
        out << c.title << (power != nullptr ? ": on, " : ": ") << bits.joinIntoString (", ") << "\n";
    }
    return out;
}

juce::String CommandCenter::undo()
{
    if (undoStack.empty()) return {};
    if (heard != 0) preview (heard, false);
    auto p = undoStack.back(); undoStack.pop_back();
    write (p.changes, false);
    redoStack.push_back (p);
    return p.title.isNotEmpty() ? p.title : p.summary.joinIntoString ("; ");
}

juce::String CommandCenter::redo()
{
    if (redoStack.empty()) return {};
    if (heard != 0) preview (heard, false);
    auto p = redoStack.back(); redoStack.pop_back();
    write (p.changes, true);
    undoStack.push_back (p);
    return p.title.isNotEmpty() ? p.title : p.summary.joinIntoString ("; ");
}
}
