#include "Assistant.h"
#include "../PluginProcessor.h"
#include <regex>

namespace mu::assist
{
namespace
{
using Rx = std::regex;
bool has (const std::string& s, const char* pattern) { return std::regex_search (s, Rx (pattern)); }
bool whole (const std::string& s, const char* pattern) { return std::regex_match (s, Rx (pattern)); }

// ---- the words for a change in feel
struct Noun { const char* words; const char* what; bool problem; };
const Noun kNouns[] = {
    { "\\b(reverb|verb|ambien[ct]e|room sound)\\b", "reverb", false },
    { "\\b(echo(es)?|delay|repeats)\\b", "echo", false },
    { "\\b(compress(ion|or|ed)|squash(ed)?)\\b", "compression", false },
    { "\\b(saturation|drive|grit|distortion|dirt|crunch)\\b", "saturation", false },
    { "\\b(width|stereo spread)\\b", "width", false },
    { "\\b(volume|level|gain|loudness)\\b", "level", false },
    { "\\b(auto-?tune|tuning|pitch correction)\\b", "tuning", false },
    { "\\b(doubl(er|es|ing))\\b", "doubling", false },
    { "\\b(bass|low end|lows|bottom end|body|weight)\\b", "body", false },
    { "\\b(highs|treble|top end|brightness|sparkle|shine)\\b", "brightness", false },
    { "\\bair\\b", "air", false },
    { "\\b(presence|bite)\\b", "presence", false },
    { "\\bwarmth\\b", "warmth", false },
    { "\\b(clarity|definition)\\b", "clarity", false },
    { "\\b(punch|snap)\\b", "punch", false },
    { "\\b(mud|muddiness)\\b", "mud", true },
    { "\\bharshness\\b", "harshness", true },
    { "\\bboxiness\\b", "boxiness", true },
    { "\\b(sibilance|esses|ess sounds|s sounds)\\b", "sibilance", true },
    { "\\b(boom|boominess|rumble)\\b", "boom", true },
};
struct Adjective { const char* words; const char* what; int dir; bool problem; };
const Adjective kAdjectives[] = {
    { "\\bwarm(er)?\\b", "warmth", 1, false },
    { "\\bbright(er)?\\b", "brightness", 1, false },
    { "\\b(dark(er)?|duller)\\b", "brightness", -1, false },
    { "\\b(airy|airier)\\b", "air", 1, false },
    { "\\b(full(er)?|thick(er)?|fatter|bigger|beefier|deeper)\\b", "body", 1, false },
    { "\\bthinner\\b", "body", -1, false },
    { "\\b(thin|weak|small|tinny)\\b", "body", 1, true },          // said as a complaint: it lacks body
    { "\\b(dull|muffled|lifeless)\\b", "brightness", 1, true },
    { "\\b(clear(er)?|crisp(er)?|more defined)\\b", "clarity", 1, false },
    { "\\b(present|forward|upfront|up front)\\b", "presence", 1, false },
    { "\\bmudd(y|ier)\\b", "mud", -1, true },
    { "\\b(harsh(er)?|piercing|shrill)\\b", "harshness", -1, true },
    { "\\bsmooth(er)?\\b", "harshness", -1, true },
    { "\\bbox(y|ier)\\b", "boxiness", -1, true },
    { "\\b(nasal|honky)\\b", "nasal", -1, true },
    { "\\bboom(y|ier)\\b", "boom", -1, true },
    { "\\b(sibilant|hissy|essy)\\b", "sibilance", -1, true },
    { "\\b(dry|drier|dryer)\\b", "reverb", -1, false },
    { "\\bwet(ter)?\\b", "reverb", 1, false },
    { "\\bloud(er)?\\b", "level", 1, false },
    { "\\b(quiet(er)?|soft(er)?)\\b", "level", -1, false },
    { "\\bwide(r)?\\b", "width", 1, false },
    { "\\bnarrow(er)?\\b", "width", -1, false },
    { "\\bpunch(y|ier)\\b", "punch", 1, false },
    { "\\b(tight(er)?|more even|more consistent|more controlled|stead(y|ier))\\b", "compression", 1, false },
    { "\\b(more dynamic|more open|breathe)\\b", "compression", -1, false },
    { "\\b(gritt(y|ier)|dirt(y|ier)|crunch(y|ier)|edg(y|ier))\\b", "saturation", 1, false },
    { "\\bclean(er)?\\b", "saturation", -1, false },
    { "\\b(natural|less processed)\\b", "natural", 1, false },
    { "\\b(robotic|hard tune|hard-tune)\\b", "tuning", 1, false },
};
const char* kMore = "\\b(more|increase|raise|boost|extra|turn up|bring up|push|add|louder|bigger|heavier|harder|not enough|too little)\\b";
const char* kLess = "\\b(less|decrease|reduce|lower|cut|turn down|bring down|back off|pull back|tame|ease|too much|too many)\\b";
const char* kSlight = "\\b(slightly|a bit|a little|a touch|a tad|subtle|subtly|gently|just a|tiny)\\b";
const char* kLots = "\\b(a lot|much|way|really|very|loads|far|heavily|massively)\\b";
const char* kOff = "\\b(off|disable|remove|without|kill|lose|bypass|mute|take (off|out|away)|get rid of)\\b";
const char* kOn = "\\b(turn on|switch on|enable|add (a|an|some|the)|use (a|an|some|the)|give me|put (a|an|some))\\b";

// ---- complete sounds that can be asked for by describing them. The names are the plugin's own presets.
struct Sound { const char* words; bool chain; const char* name; };
const Sound kSounds[] = {
    { "\\b(drill|aggressive|angry|in your face|hard trap)\\b", true, "Rap vocal - aggressive" },
    { "\\b(cut through|on top of the beat|in front of the beat|over the beat|forward and loud|loud and clear|radio ready|like a record|industry)\\b", true, "Rap vocal - forward and loud" },
    { "\\b(punchy rap|punchy vocal|boom ?bap)\\b", true, "Rap vocal - punchy" },
    { "\\b(melodic trap|hard tuned?|tuned trap|auto-?tune(d)? (sound|effect|vibe|vocal))\\b", true, "Melodic trap - hard tune" },
    { "\\b(r ?& ?b|rnb|silky|soulful|smooth (vocal|singing|melodic|sound))\\b", true, "Melodic vocal - smooth" },
    { "\\b(pop (vocal|sound|vibe)|bright pop)\\b", true, "Melodic vocal - bright pop" },
    { "\\b(backing vocals?|background vocals?)\\b", true, "Backing vocals" },
    { "\\b(podcast|spoken word|voice ?over)\\b", true, "Spoken word" },
    { "\\b(noisy recording|bad recording|clean up (the|this|my) recording|recording clean-?up)\\b", true, "Recording clean-up" },
    { "\\b(wide ad-?libs?)\\b", false, "Wide adlibs" },
    { "\\b(ad-?libs?)\\b", true, "Adlibs" },
    { "\\b(stacked hook|hook stack|big hook|huge hook|massive hook)\\b", false, "Stacked hook" },
    { "\\b(telephone|phone (call|voice|effect|verse|sound)|on the phone|through a phone)\\b", false, "Phone verse" },
    { "\\b(radio (voice|intro|effect|sound)|old radio|am radio)\\b", false, "Radio intro" },
    { "\\b(robot|vocoder)\\b", false, "Robot hook" },
    { "\\b(lo-?fi|vintage|old tape|cassette|dusty)\\b", false, "Lo-fi memory" },
    { "\\b(under ?water|next room|through a wall)\\b", false, "Underwater" },
    { "\\b(demon|devil|monster|evil|deep voice)\\b", false, "Demon double" },
    { "\\b(choir|lots of voices|many voices)\\b", false, "Choir of one" },
    { "\\b(slowed|screwed)\\b", false, "Slowed outro" },
    { "\\b(trance|stutter(ed|ing)?|gated vocal|chopp(y|ed))\\b", false, "Trance chop" },
    { "\\b(intimate|ballad|whisper(y)?|close and soft)\\b", false, "Intimate ballad" },
    { "\\b(clean (rap|verse))\\b", false, "Clean rap verse" },
};
// ---- the plugin's own one-press jobs
struct Job { const char* words; const char* id; };
const Job kJobs[] = {
    { "\\b((find|detect|work out|get|what('s| is)|which) (the |my |this |its )?(song's |track's |song |track )?key)\\b", "key.find" },
    { "\\b((fit|match|set|time|sync) (the |my )?(reverb|verb|room) (to|for|with) (the |my |this )?(song|tempo|track|beat|bpm|vocal|voice))\\b", "reverb.fit" },
    { "\\b((set|sort|dial in|do|fix|fit) (up )?(the |my )?compress(or|ion) (for me|automatically|up|for (this|the|my) (track|vocal|voice|beat))|sort (out )?(the |my )?compress(or|ion)|auto ?compress(or|ion)?)\\b", "comp.auto" },
    { "\\b((fit|match|set) (the |my )?(tone|eq) (to|for) (the |my |this )?(voice|vocal|track)|auto ?eq)\\b", "tone.fit" },
    { "\\b((reset|flatten|clear|wipe) (the |my )?eq)\\b", "eq.reset" },
};
const char* kFinish = "\\b((finish|mix) (it|this|that|my|the)( (vocal|voice|track|beat|verse|hook|take|recording|song))?( for me)?|mix (it )?for me|auto ?mix|do your (thing|magic)|work your magic"
                      "|make (it|this|that|my vocal|the vocal|my voice|the voice|my track|the track|the beat|my beat) sound (a lot |much |way |so much |really )?(better|good|great|amazing|professional|pro|finished|polished|expensive|proper|clean and loud))\\b";
const char* kRoom = "\\b(make (some |more )?(room|space)( in (the|my) (beat|instrumental|track|music))?( for (the|my) (vocal|voice|vocals))?|(fix|sort|clear) (the |that )?(clash(es)?|masking)|carve (out )?(the |my )?(beat|instrumental)|duck (the |my )?(beat|instrumental)"
                    "|(the |my )?(beat|instrumental) is (covering|drowning|burying|masking|over) (the |my )?(vocal|voice|vocals)|(the |my )?(vocal|voice|vocals) (is|are|gets?) (buried|drowned|lost|covered))\\b";
// ---- the other tracks of the song, by what they are
struct TrackWord { const char* words; int role; };
const TrackWord kTrackWords[] = {
    { "kick", (int) Role::Kick }, { "808s?|sub|bass", (int) Role::Bass808 }, { "drums?|snare|claps?|hi-?hats?|hats|percussion|percs?", (int) Role::Drums },
    { "melod(y|ies)|keys|piano|guitar|synth|pad|sample|chords|strings", (int) Role::Melody }, { "beat|instrumental", (int) Role::Beat }, { "fx|risers?", (int) Role::FX },
    { "backing vocals?|backing|ad-?libs?", (int) Role::BackingVocal }, { "lead vocals?|lead|vocals?|voice", (int) Role::Vocal },
};
// "the kick", "my 808": with the article it is a track; "more bass" without one is the tone of this track
const char* kTrack = "\\b(the|my|that|this) (kick|808s?|sub|bass|drums?|snare|claps?|hi-?hats?|hats|percussion|percs?|melod(y|ies)|keys|piano|guitar|synth|pad|sample|chords|strings|beat|instrumental|fx|risers?|backing vocals?|ad-?libs?)\\b";
const char* kTrackVocal = "\\b(the|my) (lead vocals?|vocals?|voice)\\b.*\\b(up|down|louder|quieter|loud|quiet)\\b|\\b(turn|bring|push|pull) (up |down )?(the|my) (lead vocals?|vocals?|voice)\\b";
const char* kBalance = "\\b(balance (the |my |this |all (the )?)?(mix|levels?|session|tracks|beat|song|everything|instruments|it)|level (everything|it all|all of (it|them)|the tracks|the mix|them all|the beat|the instruments)"
                       "|(set|sort|fix|do|get) (the |my |all the )?levels( (right|ready|for me))?|gain ?stag(e|ing)|sits? (nice|nicely|right|well|better|good|properly)|rough mix|static mix)\\b";
const char* kLevelsBack = "\\b((put|set|get) (the |my )?levels back|levels back|undo (the |that )?(balance|levels?)|unbalance)\\b";
const char* kMaster = "\\b(master (it|this|that|the|my)( (song|track|beat|mix|tune))?( for me)?|(do|make|give me) (a|the) master|mastering|master for (streaming|spotify|youtube|apple music))\\b";

// ---- the tools that can be named for an exact setting
struct Tool { const char* words; const char* cmd; };
const Tool kTools[] = {
    { "\\b(compress(or|ion)?|comp)\\b", "comp.set" }, { "\\b(reverb|verb)\\b", "reverb.set" }, { "\\b(echo(es)?|delay)\\b", "echo.set" },
    { "\\b(saturat(ion|or|e)|drive)\\b", "sat.set" }, { "\\b(de-?ess(er|ing)?)\\b", "deess.set" }, { "\\b(auto-?tune|tun(e|ing)|pitch correction)\\b", "tune.set" },
    { "\\b(doubl(er|es?|ing))\\b", "doubler.set" }, { "\\bgate\\b", "gate.set" }, { "\\b(eq|equali[sz]er)\\b", "eq.set" }, { "\\b(output)\\b", "output.set" },
    { "\\b(harmon(y|ies|izer|iser))\\b", "harmony.set" }, { "\\b(rider)\\b", "rider.set" }, { "\\b(smooth(er|ing)? tool|resonance)\\b", "smooth.set" },
    { "\\b(lo-?fi)\\b", "lofi.set" }, { "\\b(phone|telephone|megaphone|radio)\\b", "phone.set" }, { "\\b(chorus|flanger|phaser)\\b", "motion.set" },
};
const std::pair<const char*, const char*> kAliases[] = { { "wet", "mix" }, { "blend", "mix" }, { "pre-delay", "predelay" }, { "pre delay", "predelay" }, { "time", "decay" },
                                                        { "frequency", "freq" }, { "low cut", "lowCut" }, { "semis", "semitones" }, { "amount", "mix" } };

std::string normalise (const juce::String& text)
{
    auto t = text.toLowerCase().replace ("\xe2\x80\x99", "'").replace ("mu-01", " ").replace ("mu01", " ");
    std::string s = " " + t.toStdString() + " ";
    for (auto& c : s) if (c == '?' || c == '!' || c == '"' || c == '(' || c == ')' || c == ':') c = ' ';
    // a full stop ends a sentence unless it is inside a number
    for (size_t i = 1; i + 1 < s.size(); ++i)
        if (s[i] == '.' && ! (std::isdigit ((unsigned char) s[i - 1]) && std::isdigit ((unsigned char) s[i + 1]))) s[i] = ',';
    return std::regex_replace (s, Rx ("\\s+"), " ");
}

std::vector<std::string> clauses (const std::string& s)
{
    std::vector<std::string> out;
    const Rx cut (",|;|\\band\\b|\\bbut\\b|\\bthen\\b|\\balso\\b|\\bplus\\b");
    std::sregex_token_iterator it (s.begin(), s.end(), cut, -1), end;
    for (; it != end; ++it)
    {
        auto c = std::regex_replace (it->str(), Rx ("^\\s+|\\s+$"), "");
        if (! c.empty()) out.push_back (" " + c + " ");
    }
    return out;
}

float amountOf (const std::string& c) { return has (c, kSlight) ? 0.5f : has (c, kLots) ? 1.8f : 1.0f; }

juce::String describe (const Move& m)
{
    const juce::String size = m.amount < 0.8f ? "slightly " : m.amount > 1.4f ? "a lot " : "";
    if (m.what == "natural") return m.dir > 0 ? size + "more natural" : size + "more worked";
    return size + (m.dir > 0 ? "more " : "less ") + m.what;
}

// an exact setting, an on or an off, or a named choice, for a tool the clause names
bool readSetting (const std::string& c, const juce::var& catalogue, Step& out)
{
    const bool relative = has (c, kMore) || has (c, kLess);
    for (auto& tool : kTools)
    {
        if (! has (c, tool.words)) continue;
        const juce::var* cmd = nullptr;
        if (auto* list = catalogue.getArray()) for (auto& entry : *list) if (entry["do"].toString() == tool.cmd) cmd = &entry;
        if (cmd == nullptr) continue;
        auto* args = (*cmd)["args"].getDynamicObject();
        if (args == nullptr) continue;
        auto* req = new juce::DynamicObject();
        juce::var request (req);
        req->setProperty ("do", juce::String (tool.cmd));
        int named = 0;
        for (auto& a : args->getProperties())
        {
            const auto name = a.name.toString();
            const auto type = a.value["type"].toString();
            if (type == "choice")
            {
                if (auto* choices = a.value["choices"].getArray())
                    for (auto& choice : *choices)
                    {
                        const auto word = choice.toString().toLowerCase().retainCharacters ("abcdefghijklmnopqrstuvwxyz0123456789 /-");
                        if (word.length() >= 3 && juce::String (c).contains (" " + word + " ")) { req->setProperty (name, choice.toString()); ++named; }
                    }
                continue;
            }
            if (type == "bool") continue;
            juce::StringArray spoken { name.toLowerCase() };
            for (auto& alias : kAliases) if (name == alias.second) spoken.add (alias.first);
            for (auto& word : spoken)
            {
                std::smatch m;
                if (std::regex_search (c, m, Rx ("\\b" + word.toStdString() + "\\b(?: (?:to|at|of|=|is))? (-?\\d+(?:\\.\\d+)?)")))
                { req->setProperty (name, std::stod (m[1].str())); ++named; break; }
            }
        }
        const bool hasPower = args->hasProperty ("on");
        if (named > 0) { if (hasPower && ! has (c, kOff)) req->setProperty ("on", true); }
        else if (relative) continue;                                   // "more reverb" is a change in feel, not an exact setting
        else if (hasPower && has (c, kOff)) req->setProperty ("on", false);
        else if (hasPower && (has (c, kOn) || has (c, "\\b(on)\\b"))) req->setProperty ("on", true);
        else continue;
        out.kind = Step::Kind::Set;
        juce::Array<juce::var> list; list.add (request);
        out.commands = list;
        return true;
    }
    return false;
}

bool readMoves (const std::string& c, std::vector<Move>& out)
{
    const bool more = has (c, kMore), less = has (c, kLess);
    const bool invert = has (c, "\\b(too|less|not so|not as|isn't|is not|not)\\b");
    const float amount = amountOf (c);
    bool any = false;
    juce::StringArray seen;
    for (auto& n : kNouns)
    {
        if (! has (c, n.words) || seen.contains (n.what)) continue;
        if (! n.problem && more == less) continue;                     // "the reverb" alone says nothing about which way
        out.push_back ({ n.what, n.problem ? (more && ! less ? 1 : -1) : (less ? -1 : 1), amount });
        seen.add (n.what); any = true;
    }
    for (auto& a : kAdjectives)
    {
        if (! has (c, a.words) || seen.contains (a.what)) continue;
        // "tune" as a tool name is not the word "natural"; "clean" next to a tool name is that tool's style
        out.push_back ({ a.what, a.problem ? a.dir : (invert ? -a.dir : a.dir), amount });
        seen.add (a.what); any = true;
    }
    return any;
}
}

juce::StringArray Assistant::shapeNames()
{
    return { "warmth", "brightness", "air", "body", "clarity", "presence", "harshness", "mud", "boxiness", "nasal", "boom", "sibilance",
             "reverb", "echo", "compression", "punch", "level", "width", "saturation", "tuning", "doubling", "natural" };
}

juce::StringArray Assistant::soundNames()
{
    juce::StringArray out;
    for (auto& k : kSounds) out.addIfNotAlreadyThere (juce::String (k.chain ? "chain:" : "sound:") + k.name);
    return out;
}

juce::StringArray Assistant::actionNames()
{
    juce::StringArray out;
    for (auto& j : kJobs) out.add (j.id);
    return out;
}

int Assistant::roleOfTrackWord (const juce::String& word)
{
    const auto w = " " + word.toLowerCase().toStdString() + " ";
    for (auto& t : kTrackWords) if (has (w, (std::string ("\\b(") + t.words + ")\\b").c_str())) return t.role;
    return -1;
}

Reading Assistant::read (const juce::String& text, const juce::var& catalogue, bool haveFindings, bool haveOffer, bool otherTracks)
{
    Reading r;
    const auto all = normalise (text);
    r.question = has (all, "^ (what|why|how|when|which|who|is|are|does|do|should|could i|can i|explain|tell me about|what's|whats)\\b");
    bool unknown = false, gentle = false, firm = false, analyse = false;
    std::vector<Move> moves;
    auto flush = [&] { if (! moves.empty()) { Step s; s.kind = Step::Kind::Shape; s.moves = moves; r.steps.push_back (s); moves.clear(); } };

    const auto parts = clauses (all);
    for (auto& c : parts)
    {
        if (whole (c, " (please )?(undo|undo that|undo it|take that back) ")) { flush(); r.steps.push_back ({ haveOffer ? Step::Kind::PutBack : Step::Kind::Undo, {}, {}, 1.0f }); continue; }
        if (whole (c, " (please )?redo( that| it)? ")) { flush(); r.steps.push_back ({ Step::Kind::Redo, {}, {}, 1.0f }); continue; }
        if (whole (c, " (ok(ay)? |yes |yeah |cool |nice |great |alright )*(keep( it| that| them| this| those| the changes)?( all)?|i (really )?(like|love) (it|that|this|them)|(that |it |this )?sounds? (good|great|better|nice|perfect|right)|perfect|love it|that works|that's (good|great|better|it|perfect)|yes|yeah|yep|ok|okay|go with (it|that))( thanks| thank you| please)? "))
        {
            if (haveOffer) { flush(); r.steps.push_back ({ Step::Kind::Keep, {}, {}, 1.0f }); haveOffer = false; }
            else if (haveFindings && parts.size() == 1 && whole (c, " (yes|yeah|yep|ok|okay)( please)? ")) { flush(); r.steps.push_back ({ Step::Kind::ApplyFindings, {}, {}, 1.0f }); haveFindings = false; }
            continue;                                                   // with nothing to keep it is only a pleasantry
        }
        if (haveOffer && whole (c, " (no|nope|no thanks|cancel( it| that)?|put (it|that|them) back|go back|revert( it| that)?|never ?mind|i (don't|do not) like (it|that|this)|(that|it) (sounds|is|was) worse|take (it|that) (off|out|away)|change it back) "))
        { flush(); r.steps.push_back ({ Step::Kind::PutBack, {}, {}, 1.0f }); haveOffer = false; continue; }
        if (has (c, "\\b(analy[sz]e|analysis|have a listen|listen to|check (my|the|this|it)|diagnose)\\b") || has (c, "\\bwhat (could|can|would|should|might)\\b.*\\b(better|improve|fix|change|help)\\b")
            || has (c, "\\bhow (does|do|is) (it|this|that|my|the)\\b.*\\bsound") || has (c, "\\bwhat('s| is) wrong\\b") || has (c, "\\b(any|got) (suggestions|ideas|tips|advice)\\b") || has (c, "\\b(improve|fix) (my|the|this) (vocal|voice|track|mix|sound)\\b"))
        { analyse = true; continue; }
        if (haveFindings && (has (c, "\\b(make|do|apply|use|put in|go with|try)\\b.*\\b(those|these|them|that|the changes|the fixes|the suggestions|suggestions|changes|fixes|all of)\\b") || whole (c, " (please )?(go ahead|do it|go for it|fix (it|them|that)|sure)( please)? ")))
        {
            flush(); r.steps.push_back ({ Step::Kind::ApplyFindings, {}, {}, 1.0f }); haveFindings = false;
            if (has (c, "\\b(gentl[ey]|subtl[ey]|light(ly)?|careful(ly)?|natural(ly)?)\\b")) gentle = true;
            if (has (c, "\\b(strong(ly)?|firm(ly)?|hard(er)?|fully|aggressive(ly)?)\\b")) firm = true;
            continue;
        }
        // the same again, or some of it taken back: "more", "even more", "too much", "a bit less"
        if (whole (c, " (ok(ay)? |yeah |yes |nice |and |now )*(please )?((even|a bit|a little|a lot|much|way|slightly|still) )?(more|more of that|further|go further|keep going|push it( (more|further|harder))?|harder|again|same again)( please)? "))
        { flush(); Step again; again.kind = Step::Kind::Again; again.strength = amountOf (c); r.steps.push_back (again); continue; }
        if (whole (c, " (ok(ay)? |no |hmm |nah )*((that's|thats|that is|it's|its|it is) )?((a bit|a little|a lot|much|way|slightly|far) )?(too much|too far|too strong|over the top|overdone|less|less of that)( now)? ")
            || whole (c, " (ok(ay)? |no |hmm |nah )*(please )?(back (it|that) off|ease (it|that)? ?off|pull (it|that) back|tone (it|that) down|half (of )?that|not (so|that|as) much)( (a bit|a little|slightly|a lot))?( please)? "))
        { flush(); Step again; again.kind = Step::Kind::Again; again.strength = has (c, kLots) ? -0.8f : has (c, kSlight) ? -0.3f : -0.5f; r.steps.push_back (again); continue; }

        const bool taking = has (c, kOff) || has (c, kLess);
        if (has (c, kLevelsBack)) { flush(); Step back; back.kind = Step::Kind::LevelsBack; r.steps.push_back (back); continue; }
        if (! has (c, kOff) && has (c, kBalance)) { flush(); Step bal; bal.kind = Step::Kind::Balance; r.steps.push_back (bal); continue; }
        // "cut through the beat" and "over the beat" describe this track; they do not ask anything of the beat
        if (otherTracks && ! has (c, kRoom) && ! has (c, "\\b(through|over|on top of|in front of|above|against) (the|my) (beat|instrumental)\\b") && (has (c, kTrack) || has (c, kTrackVocal)))
        {
            std::smatch m;
            std::string word;
            if (std::regex_search (c, m, Rx (kTrack))) word = m[2].str();
            else word = "vocal";
            flush(); Step t; t.kind = Step::Kind::Track; t.name = juce::String (word); t.text = juce::String (c).trim(); r.steps.push_back (t); continue;
        }
        if (! taking && has (c, kRoom)) { flush(); Step room; room.kind = Step::Kind::Room; r.steps.push_back (room); continue; }
        if (! taking && has (c, kMaster)) { flush(); Step m; m.kind = Step::Kind::Master; r.steps.push_back (m); continue; }
        if (! taking && has (c, kFinish)) { flush(); Step f; f.kind = Step::Kind::Finish; r.steps.push_back (f); continue; }
        {
            bool job = false;
            for (auto& j : kJobs) if (has (c, j.words)) { flush(); Step a; a.kind = Step::Kind::Action; a.name = j.id; r.steps.push_back (a); job = true; break; }
            if (job) continue;
        }
        // a sound described in words ("a drill vocal", "like a phone call"). Not when a tool is being switched or
        // set to a number, and not when something is being taken away: those are about the tool that is named.
        if (! has (c, kOff) && ! has (c, "\\b(less|reduce|lower|decrease|turn down|bring down|too much|too many)\\b")
            && ! has (c, "\\b((turn|switch) (it |the |that |my )?on|enable)\\b") && ! has (c, "\\d"))
        {
            bool sound = false;
            for (auto& k : kSounds) if (has (c, k.words)) { flush(); Step p; p.kind = Step::Kind::Sound; p.name = k.name; p.chain = k.chain; r.steps.push_back (p); sound = true; break; }
            if (sound) continue;
        }
        Step set;
        if (readSetting (c, catalogue, set)) { flush(); r.steps.push_back (set); continue; }
        if (readMoves (c, moves)) continue;
        if (whole (c, " (ok(ay)?|thanks|thank you|please|hi|hey|hello|nice|cool|great|alright|right|so|can you|could you|i like it|i love it|for me|now)( (ok(ay)?|thanks|thank you|please|nice|cool|great|now))* ")) continue;
        if (has (c, "\\b(gentl[ey]|subtl[ey]|not too much|don't overdo|do not overdo)\\b")) { gentle = true; continue; }
        unknown = true;
    }
    flush();

    // "make those changes but keep it natural": natural is how firmly the findings go in, not a change of its own
    Step* findingsStep = nullptr;
    for (auto& s : r.steps) if (s.kind == Step::Kind::ApplyFindings) findingsStep = &s;
    if (findingsStep != nullptr)
    {
        for (auto& s : r.steps)
            if (s.kind == Step::Kind::Shape)
            {
                const auto before = s.moves.size();
                s.moves.erase (std::remove_if (s.moves.begin(), s.moves.end(), [] (const Move& m) { return m.what == "natural" && m.dir > 0; }), s.moves.end());
                if (s.moves.size() != before) gentle = true;
            }
        r.steps.erase (std::remove_if (r.steps.begin(), r.steps.end(), [] (const Step& s) { return s.kind == Step::Kind::Shape && s.moves.empty(); }), r.steps.end());
        for (auto& s : r.steps) if (s.kind == Step::Kind::ApplyFindings) s.strength = gentle ? 0.6f : firm ? 1.3f : 1.0f;
    }
    if (analyse)
    {
        // asked to analyse when the analysis is already there and something else was asked for too: the something else wins
        if (r.steps.empty()) r.steps.push_back ({ Step::Kind::Analyse, {}, {}, 1.0f });
    }
    r.sure = ! unknown && ! r.steps.empty();
    return r;
}

juce::String Assistant::schema (const juce::StringArray& commandIds)
{
    auto quoted = [] (const juce::StringArray& a) { juce::StringArray q; for (auto& s : a) q.add ("\"" + s + "\""); return q.joinIntoString (","); };
    return "{\"type\":\"object\",\"properties\":{"
           "\"steps\":{\"type\":\"array\",\"maxItems\":4,\"items\":{\"type\":\"object\",\"properties\":{"
             "\"do\":{\"enum\":[\"answer\",\"analyse\",\"apply_findings\",\"shape\",\"set\",\"keep\",\"put_back\",\"undo\",\"sound\",\"finish\",\"master\",\"action\",\"room\",\"balance\"]},"
             "\"sound\":{\"enum\":[" + quoted (soundNames()) + "]},"
             "\"action\":{\"enum\":[" + quoted (actionNames()) + "]},"
             "\"strength\":{\"enum\":[\"gentle\",\"normal\",\"firm\"]},"
             "\"moves\":{\"type\":\"array\",\"maxItems\":5,\"items\":{\"type\":\"object\",\"properties\":{"
               "\"what\":{\"enum\":[" + quoted (shapeNames()) + "]},\"dir\":{\"enum\":[\"more\",\"less\"]},\"amount\":{\"enum\":[\"slightly\",\"some\",\"a lot\"]}},"
               "\"required\":[\"what\",\"dir\",\"amount\"],\"additionalProperties\":false}},"
             "\"commands\":{\"type\":\"array\",\"maxItems\":6,\"items\":{\"type\":\"object\",\"properties\":{\"do\":{\"enum\":[" + quoted (commandIds) + "]}},"
               "\"required\":[\"do\"],\"additionalProperties\":{\"type\":[\"number\",\"string\",\"boolean\"]}}}},"
             "\"required\":[\"do\"],\"additionalProperties\":false}},"
           "\"say\":{\"type\":\"string\",\"maxLength\":420}},"
           "\"required\":[\"steps\",\"say\"],\"additionalProperties\":false}";
}

Reading Assistant::readModel (const juce::String& json, const juce::StringArray& commandIds)
{
    Reading r;
    // a model without the schema (an old helper) may wrap the object in text: take the outermost braces
    const auto body = json.fromFirstOccurrenceOf ("{", true, false).upToLastOccurrenceOf ("}", true, false);
    const auto v = juce::JSON::parse (body);
    if (! v.isObject()) return r;
    r.say = v["say"].toString().trim().substring (0, 420);
    const auto shapes = shapeNames();
    if (auto* steps = v["steps"].getArray())
        for (auto& item : *steps)
        {
            if ((int) r.steps.size() >= 4) break;
            const auto what = item["do"].toString();
            Step s;
            if (what == "analyse") s.kind = Step::Kind::Analyse;
            else if (what == "apply_findings")
            {
                s.kind = Step::Kind::ApplyFindings;
                const auto strength = item["strength"].toString();
                s.strength = strength == "gentle" ? 0.6f : strength == "firm" ? 1.3f : 1.0f;
            }
            else if (what == "keep") s.kind = Step::Kind::Keep;
            else if (what == "put_back") s.kind = Step::Kind::PutBack;
            else if (what == "undo") s.kind = Step::Kind::Undo;
            else if (what == "finish") s.kind = Step::Kind::Finish;
            else if (what == "master") s.kind = Step::Kind::Master;
            else if (what == "room") s.kind = Step::Kind::Room;
            else if (what == "balance") s.kind = Step::Kind::Balance;
            else if (what == "sound")
            {
                const auto named = item["sound"].toString();
                if (! soundNames().contains (named)) continue;
                s.kind = Step::Kind::Sound; s.chain = named.startsWith ("chain:"); s.name = named.fromFirstOccurrenceOf (":", false, false);
            }
            else if (what == "action")
            {
                if (! actionNames().contains (item["action"].toString())) continue;
                s.kind = Step::Kind::Action; s.name = item["action"].toString();
            }
            else if (what == "shape")
            {
                s.kind = Step::Kind::Shape;
                if (auto* moves = item["moves"].getArray())
                    for (auto& m : *moves)
                    {
                        const auto name = m["what"].toString();
                        const auto dir = m["dir"].toString(), amount = m["amount"].toString();
                        if (! shapes.contains (name) || (dir != "more" && dir != "less") || s.moves.size() >= 5) continue;
                        s.moves.push_back ({ name, dir == "more" ? 1 : -1, amount == "slightly" ? 0.5f : amount == "a lot" ? 1.8f : 1.0f });
                    }
                if (s.moves.empty()) continue;
            }
            else if (what == "set")
            {
                s.kind = Step::Kind::Set;
                juce::Array<juce::var> kept;
                if (auto* list = item["commands"].getArray())
                    for (auto& c : *list) if (c.isObject() && commandIds.contains (c["do"].toString()) && kept.size() < 6) kept.add (c);
                if (kept.isEmpty()) continue;
                s.commands = kept;
            }
            else continue;                                              // "answer", or anything not on the list: words only
            r.steps.push_back (s);
        }
    r.sure = ! r.steps.empty() || r.say.isNotEmpty();
    return r;
}

Assistant::Assistant (MUProcessor& p) : proc (p) {}

void Assistant::post (const juce::String& text, bool model, const juce::StringArray& lines, int token, int state)
{
    Turn t; t.text = text; t.model = model; t.lines = lines; t.token = token; t.state = state;
    talk.push_back (t);
    if (talk.size() > 60) talk.erase (talk.begin());
    touch();
}

void Assistant::clear()
{
    if (offerToken != 0) putBack();
    if (listening) { proc.cancelListening(); listening = false; }
    mixing = false; mixDid.clear();
    if (finishing) { proc.cancelFinish(); finishing = false; }
    if (mastering) { proc.cancelMastering(); mastering = false; }
    waiting = false; lastMoves.clear();
    talk.clear(); findings.clear();
    proc.getAI().forgetConversation();
    touch();
}

void Assistant::settle (int state)
{
    for (auto& t : talk) if (t.token == offerToken && t.state == 1) t.state = state;
    offerToken = 0; offerBefore.clear(); offerHeard = true;
    touch();
}

void Assistant::keep()
{
    if (offerToken == 0) return;
    proc.commands.apply (offerToken);
    settle (2);
}

void Assistant::putBack()
{
    if (offerToken == 0) return;
    proc.commands.discard (offerToken);
    settle (3);
}

void Assistant::compare (bool hearChange)
{
    if (offerToken == 0) return;
    proc.commands.preview (offerToken, hearChange);
    offerHeard = proc.commands.previewing() == offerToken;
    touch();
}

void Assistant::offerFrom (const std::vector<float>& before, const juce::String& lead, bool fromModel, const juce::String& ifNothingChanged)
{
    const int old = offerToken;
    const auto plan = proc.commands.adopt (before, {});
    if (plan.changes.empty())
    {
        // nothing differs from before the offer began: whatever was on offer has been undone by the request itself
        if (old != 0) settle (3);
        post (ifNothingChanged.isNotEmpty() ? ifNothingChanged : juce::String ("That is how it is set already, so nothing changed."), fromModel);
        return;
    }
    for (auto& t : talk) if (t.token == old && t.state == 1) t.state = 4;
    offerToken = plan.token; offerBefore = before; offerHeard = true;
    post (lead, fromModel, plan.summary, plan.token, 1);
}

bool Assistant::shape (const Move& m, juce::StringArray& notes)
{
    const float a = m.amount * (float) m.dir;
    auto now = [this] (const juce::String& id) { return proc.getParam (id); };
    auto isOn = [this] (const juce::String& id) { return proc.getParam (id) > 0.5f; };
    auto to = [this] (const juce::String& id, float value)
    {
        if (auto* p = proc.apvts.getParameter (id)) { const auto r = p->getNormalisableRange(); proc.setParam (id, juce::jlimit (r.start, r.end, value)); }
    };
    auto eq = [this] (EQType type, float hz, float gainDb, float q)
    {
        if (std::abs (gainDb) < 0.5f) return false;
        EQBandSettings b; b.enabled = true; b.type = type; b.freqHz = hz; b.gainDb = gainDb; b.q = q;
        bool added = false;
        if (proc.mergeEqBand (b, added) < 0) return false;
        proc.setParam (ids::eqEnabled, 1.0f);
        return true;
    };
    auto level = [&] (const juce::String& power, const juce::String& mix, float startAt)
    {
        if (m.dir > 0)
        {
            if (! isOn (power)) { to (power, 1.0f); to (mix, juce::jlimit (8.0f, 45.0f, startAt * m.amount)); }
            else to (mix, now (mix) + juce::jmax (6.0f, now (mix) * 0.6f) * m.amount);
        }
        else
        {
            if (! isOn (power)) { notes.add ("The " + m.what + " is already off."); return false; }
            const float next = now (mix) - juce::jmax (4.0f, now (mix) * 0.5f) * juce::jmin (1.6f, m.amount);
            if (next < 2.0f) to (power, 0.0f); else to (mix, next);
        }
        return true;
    };

    bool ok = true;
    // How big a move is. These were 1.5 to 2 dB and nobody could hear them: a finished vocal chain measured against
    // its own raw take moves the presence by 5 dB and the bottom by 7. "Slightly" is now about what "some" was,
    // "some" is plainly audible, and "a lot" is a different sound. Every one of them is an offer that can be put back.
    if (m.what == "warmth")          { ok = eq (EQType::Bell, 220.0f, 3.2f * a, 0.7f); eq (EQType::HighShelf, 8000.0f, -2.2f * a, 0.7f); }
    else if (m.what == "brightness") ok = eq (EQType::HighShelf, 7000.0f, 4.0f * a, 0.7f);
    else if (m.what == "air")        ok = eq (EQType::HighShelf, 11000.0f, 4.5f * a, 0.7f);
    else if (m.what == "body")       { ok = eq (EQType::LowShelf, 170.0f, 3.5f * a, 0.7f); if (m.dir > 0) eq (EQType::Bell, 240.0f, 1.5f * a, 0.8f); }
    else if (m.what == "clarity")    { ok = eq (EQType::Bell, 300.0f, -3.0f * a, 1.0f); ok = eq (EQType::Bell, 4000.0f, 3.0f * a, 0.8f) || ok; }
    else if (m.what == "presence")   ok = eq (EQType::Bell, 4000.0f, 4.0f * a, 0.8f);
    else if (m.what == "harshness")  { ok = eq (EQType::Bell, 3300.0f, 3.5f * a, 1.2f); if (m.dir < 0 && ! isOn (ids::smOn)) { to (ids::smOn, 1.0f); ok = true; } }
    else if (m.what == "mud")        ok = eq (EQType::Bell, 260.0f, 4.0f * a, 1.0f);
    else if (m.what == "boxiness")   ok = eq (EQType::Bell, 480.0f, 4.0f * a, 1.1f);
    else if (m.what == "nasal")      ok = eq (EQType::Bell, 1000.0f, 3.5f * a, 1.3f);
    else if (m.what == "boom")       ok = eq (EQType::LowShelf, 110.0f, 4.5f * a, 0.7f);
    else if (m.what == "sibilance")
    {
        if (m.dir < 0) { if (! isOn (ids::dsOn)) { to (ids::dsOn, 1.0f); to (ids::dsRange, 4.0f + 2.0f * (m.amount - 1.0f)); } else to (ids::dsRange, now (ids::dsRange) + 2.0f * m.amount); }
        else if (isOn (ids::dsOn)) { const float next = now (ids::dsRange) - 2.0f * m.amount; if (next < 0.5f) to (ids::dsOn, 0.0f); else to (ids::dsRange, next); }
        else { notes.add ("The de-esser is already off."); ok = false; }
    }
    else if (m.what == "reverb")  ok = level (ids::rvOn, ids::rvMix, 20.0f);
    else if (m.what == "echo")    ok = level (ids::dlOn, ids::dlMix, 20.0f);
    else if (m.what == "doubling") ok = level (ids::dblOn, ids::dblMix, 35.0f);
    else if (m.what == "compression")
    {
        if (m.dir > 0 && ! isOn (ids::compEnabled)) to (ids::compEnabled, 1.0f);
        else if (! isOn (ids::compEnabled)) { notes.add ("The compressor is already off."); return false; }
        to (ids::compThreshold, now (ids::compThreshold) - 5.0f * a);
        to (ids::compRatio, juce::jmax (1.5f, now (ids::compRatio) + 1.0f * a));
    }
    else if (m.what == "punch")
    {
        if (isOn (ids::compEnabled)) { to (ids::compAttack, now (ids::compAttack) * (1.0f + 0.6f * a)); to (ids::compRelease, now (ids::compRelease) * (1.0f - 0.15f * a)); }
        else ok = eq (EQType::Bell, 4500.0f, 1.4f * a, 0.9f);
    }
    else if (m.what == "level") to (ids::outputGain, now (ids::outputGain) + 3.0f * a);
    else if (m.what == "width") to (ids::stWidth, now (ids::stWidth) + 25.0f * a);
    else if (m.what == "saturation")
    {
        if (m.dir > 0) { if (! isOn (ids::satOn)) { to (ids::satOn, 1.0f); to (ids::satDrive, 7.0f * m.amount); } else to (ids::satDrive, now (ids::satDrive) + 5.0f * m.amount); }
        else if (isOn (ids::satOn)) { const float next = now (ids::satDrive) - 5.0f * m.amount; if (next < 1.0f) to (ids::satOn, 0.0f); else to (ids::satDrive, next); }
        else { notes.add ("The saturation is already off."); ok = false; }
    }
    else if (m.what == "tuning")
    {
        if (m.dir > 0) { to (ids::tuneOn, 1.0f); to (ids::tuneSpeed, now (ids::tuneSpeed) * (1.0f - juce::jmin (0.8f, 0.4f * m.amount))); }
        else if (isOn (ids::tuneOn)) { to (ids::tuneSpeed, now (ids::tuneSpeed) * (1.0f + 0.5f * m.amount) + 10.0f); to (ids::tuneHumanise, now (ids::tuneHumanise) + 10.0f * m.amount); }
        else { notes.add ("Pitch correction is already off."); ok = false; }
    }
    else if (m.what == "natural")
    {
        // every tool that is working eases off a little; nothing is switched off and nothing is reset
        const float e = m.amount * (float) m.dir;
        if (isOn (ids::compEnabled)) { to (ids::compRatio, juce::jmax (1.5f, now (ids::compRatio) * (1.0f - 0.15f * e))); to (ids::compThreshold, now (ids::compThreshold) + 2.0f * e); }
        if (isOn (ids::tuneOn)) to (ids::tuneSpeed, now (ids::tuneSpeed) + 20.0f * e);
        if (isOn (ids::satOn)) to (ids::satDrive, juce::jmax (0.0f, now (ids::satDrive) - 2.0f * e));
        if (isOn (ids::dsOn)) to (ids::dsRange, juce::jmax (1.0f, now (ids::dsRange) - 1.0f * e));
        if (isOn (ids::rvOn)) to (ids::rvMix, now (ids::rvMix) * (1.0f - 0.15f * e));
    }
    else ok = false;
    if (! ok && notes.isEmpty()) notes.add ("The EQ has no room left for " + describe (m) + " (it is already moving that area as far as it sensibly should).");
    return ok;
}

void Assistant::say (const juce::String& typed)
{
    const auto text = typed.trim().substring (0, 400);
    if (text.isEmpty() || waiting) return;
    Turn you; you.you = true; you.text = text;
    talk.push_back (you);
    touch();

    // Smart Stutter is asked for in its own sentences: "create a stutter on the first word", then "make it fade in"
    if (aboutStutter (text, stutterTalked != 0 && juce::Time::getMillisecondCounter() - stutterTalked < 240000))
    {
        stutterTalked = juce::jmax ((juce::uint32) 1, juce::Time::getMillisecondCounter());
        post (doStutter (text));
        return;
    }
    stutterTalked = 0;

    auto reading = read (text, proc.commands.catalogue(), ! findings.empty(), offerToken != 0);
    {
        // "the bass" is another track only if there is one with the plugin on it; otherwise it is this track's own sound
        bool mineAfterAll = false;
        for (auto& st : reading.steps)
            if (st.kind == Step::Kind::Track)
            {
                const int role = roleOfTrackWord (st.name);
                bool elsewhere = false;
                for (auto& t : proc.getBus().collectTracks())
                    if (t.slot != proc.getSlot() && ((int) t.role == role || t.name.containsIgnoreCase (st.name))) elsewhere = true;
                const bool tone = st.name == "bass" || st.name == "sub";
                if (! elsewhere && ((int) proc.getEffectiveRole() == role || tone)) mineAfterAll = true;
            }
        if (mineAfterAll) reading = read (text, proc.commands.catalogue(), ! findings.empty(), offerToken != 0, false);
    }
    const auto ai = proc.getAI().getStatus();
    if (! reading.sure && ai.available && ! ai.busy)
    {
        // the plugin did not follow all of it: the language model reads the whole sentence, with the track's facts
        if (proc.getAI().ask (prompt(), text, 9000 + proc.getInstanceNumber(), schema (proc.commands.commandIds())))
        {
            fallback = reading; askedText = text; askedAnswerId = ai.answerId; askedAt = juce::Time::getMillisecondCounter();
            waiting = true;
            return;
        }
    }
    run (reading, false);
}

void Assistant::run (const Reading& reading, bool fromModel)
{
    if (reading.steps.empty())
    {
        if (reading.say.isNotEmpty()) { post (reading.say, fromModel); return; }
        const bool model = proc.getAI().getStatus().available;
        post (reading.question && ! model
                  ? "I can only answer open questions once the tutor model is installed (Setup page). Without it I can still listen to this track and tell you what I measure (say \"analyse my vocal\"), and change the sound when you ask: \"warmer\", \"less reverb\", \"compressor ratio 4\", \"undo\"."
                  : "I did not follow that. Try \"analyse my vocal\", \"make it a bit warmer\", \"less reverb\", \"compressor ratio 4\", or \"undo\".", fromModel);
        return;
    }

    std::vector<float> before;
    bool changing = false;
    juce::StringArray notes, did;
    auto begin = [&]
    {
        if (changing) return;
        changing = true;
        // a new request on top of an open offer adds to it: the offer is heard again if it was being compared
        if (offerToken != 0) { if (proc.commands.previewing() != offerToken) proc.commands.preview (offerToken, true); before = offerBefore; }
        else before = proc.commands.capture();
    };

    for (auto& step : reading.steps)
    {
        switch (step.kind)
        {
            case Step::Kind::Keep:
                if (offerToken != 0 && ! changing) { keep(); did.add ("Kept."); }
                break;
            case Step::Kind::PutBack:
                if (offerToken != 0 && ! changing) { putBack(); did.add ("Put back how it was."); }
                break;
            case Step::Kind::Undo:
            case Step::Kind::Redo:
            {
                if (changing) break;
                if (offerToken != 0) putBack();
                const auto what = step.kind == Step::Kind::Undo ? proc.commands.undo() : proc.commands.redo();
                did.add (what.isEmpty() ? juce::String (step.kind == Step::Kind::Undo ? "There is nothing to undo." : "There is nothing to redo.")
                                        : (step.kind == Step::Kind::Undo ? "Undone: " : "Done again: ") + what + ".");
                break;
            }
            case Step::Kind::Analyse:
                if (listening) { did.add ("I am already listening."); break; }
                proc.startListening();
                listening = true; listenStarted = juce::Time::getMillisecondCounter();
                did.add ("Listening to this track for " + juce::String (juce::roundToInt (MUProcessor::kListenSeconds)) + " seconds. Keep the song playing, on its busiest part if you can.");
                break;
            case Step::Kind::ApplyFindings:
            {
                if (findings.empty()) { notes.add ("I have not analysed this track yet: say \"analyse my vocal\" with the song playing."); break; }
                if (std::none_of (findings.begin(), findings.end(), [] (const Suggestion& f) { return f.kind != Suggestion::Kind::Masking && f.kind != Suggestion::Kind::VocalRoom; }))
                { notes.add ("What is left from the analysis is about another track covering this one: say \"make room in the beat\" and I will make that cut on that track's plugin."); break; }
                begin();
                int other = 0;
                for (auto s : findings)
                {
                    if (s.kind == Suggestion::Kind::Masking || s.kind == Suggestion::Kind::VocalRoom) { ++other; continue; }
                    s.band.gainDb *= step.strength; s.band.rangeDb *= step.strength; s.amountDb *= step.strength;
                    proc.applySuggestion (s);
                }
                if (other > 0) notes.add (juce::String (other) + (other == 1 ? " finding is" : " findings are") + " about another track covering this one: say \"make room in the beat\" and I will make that cut on that track's plugin.");
                did.add (step.strength < 0.9f ? "I put the findings in at a little over half strength, so the voice stays natural."
                         : step.strength > 1.1f ? "I put the findings in firmly." : "I put the findings in.");
                findings.erase (std::remove_if (findings.begin(), findings.end(), [] (const Suggestion& s) { return s.kind != Suggestion::Kind::Masking && s.kind != Suggestion::Kind::VocalRoom; }), findings.end());
                break;
            }
            case Step::Kind::Set:
            {
                const auto plan = proc.commands.check (step.commands);
                if (plan.error.isNotEmpty()) { notes.add (plan.error); break; }
                if (plan.changes.empty()) break;
                begin();
                proc.commands.put (plan);
                break;
            }
            case Step::Kind::Shape:
            {
                begin();
                juce::StringArray done;
                for (auto& m : step.moves) if (shape (m, notes)) done.add (describe (m));
                if (! done.isEmpty()) { did.add ("Here it is with " + done.joinIntoString (", ") + "."); lastMoves = step.moves; }
                break;
            }
            case Step::Kind::Again:
            {
                if (lastMoves.empty()) { notes.add ("More of what? Tell me what you want more of: \"more presence\", \"more reverb\", \"louder\"."); break; }
                begin();
                juce::StringArray done;
                for (auto m : lastMoves)
                {
                    // "more" repeats the move; "too much" takes part of it back without touching what was asked for before it
                    if (step.strength < 0.0f) { m.dir = -m.dir; m.amount *= -step.strength; } else m.amount *= step.strength;
                    if (shape (m, notes)) done.add (describe (m));
                }
                if (! done.isEmpty()) did.add ((step.strength < 0.0f ? "Eased back: " : "Further: ") + done.joinIntoString (", ") + ".");
                break;
            }
            case Step::Kind::Sound:
                begin();
                loadSound (step, did, notes);
                break;
            case Step::Kind::Action:
            {
                begin();
                const auto text = step.name == "comp.auto" ? proc.autoCompressor() : step.name == "key.find" ? proc.findKey() : step.name == "reverb.fit" ? proc.fitReverb()
                                : step.name == "tone.fit" ? proc.fitTone() : juce::String();
                if (step.name == "eq.reset") { proc.resetEQ(); did.add ("The EQ is flat again."); }
                else if (text.isNotEmpty()) did.add (text);
                break;
            }
            case Step::Kind::Finish:
            case Step::Kind::Master:
            {
                if (changing) { notes.add ("I will do the mix as its own step once you have decided on this change: it needs to listen to the track first."); break; }
                if (finishing || mastering || listening) { did.add ("I am already listening."); break; }
                if (offerToken != 0) keep();                       // what is being heard is what gets mixed
                const bool master = step.kind == Step::Kind::Master;
                jobBefore = proc.commands.capture();
                masterDecided = false; jobStarted = juce::Time::getMillisecondCounter(); mixDid.clear();
                const auto role = proc.getEffectiveRole();
                if (! master && (role == Role::Vocal || role == Role::BackingVocal))
                {
                    // A voice gets the whole pass, in the order an engineer works: listen and find what is wrong,
                    // corrective EQ, compression, and only then the peaks, esses, space and level, measured on
                    // the result of the first three.
                    proc.startListening();
                    listening = true; mixing = true; listenStarted = jobStarted;
                    did.add ("Mixing this vocal in three passes. First I am listening for what is wrong with it ("
                             + juce::String (juce::roundToInt (MUProcessor::kListenSeconds)) + " seconds), then about 25 more for the rest. Keep the song playing where the vocal is.");
                    break;
                }
                const auto text = master ? proc.startMastering() : proc.startFinish();
                did.add (text);
                if (master) mastering = proc.getMasterStage() == MUProcessor::MasterStage::Listening;
                else finishing = proc.getFinishStage() == MUProcessor::FinishStage::Listening;
                break;
            }
            case Step::Kind::Room:
                if (changing) { notes.add ("Making room is done on the other track's plugin, so ask for it on its own."); break; }
                did.add (makeRoom());
                break;
            case Step::Kind::Balance:
                if (changing) { notes.add ("Balancing is done across all the tracks, so ask for it on its own."); break; }
                did.add (balanceSession());
                break;
            case Step::Kind::LevelsBack:
                did.add (levelsBack());
                break;
            case Step::Kind::Track:
                if (changing) { notes.add ("That part is about another track: ask for it on its own and I will do it on that track's plugin."); break; }
                did.add (onTrack (step));
                break;
            case Step::Kind::Answer: break;
        }
    }

    juce::String lead = fromModel && reading.say.isNotEmpty() ? reading.say : did.joinIntoString (" ");
    if (notes.size() > 0) lead = (lead + " " + notes.joinIntoString (" ")).trim();
    if (changing)
    {
        if (lead.isEmpty()) lead = "Here is that change.";
        offerFrom (before, lead + " You are hearing it now: keep it, or put it back.", fromModel);
    }
    else if (lead.isNotEmpty()) post (lead, fromModel);
}

bool Assistant::loadSound (const Step& step, juce::StringArray& did, juce::StringArray& notes)
{
    juce::String blurb, result;
    if (step.chain)
    {
        const int i = findChainPreset (step.name);
        if (i < 0) { notes.add ("I could not find the \"" + step.name + "\" chain."); return false; }
        blurb = chainPresets()[(size_t) i].blurb;
        result = proc.applyChainPreset (i);
    }
    else
    {
        const auto& all = soundPresets();
        int i = -1;
        for (int k = 0; k < (int) all.size(); ++k) if (all[(size_t) k].name == step.name) i = k;
        if (i < 0) { notes.add ("I could not find the \"" + step.name + "\" sound."); return false; }
        blurb = all[(size_t) i].blurb;
        result = proc.applySound (i);
    }
    lastMoves.clear();
    did.add ("That is the \"" + step.name + "\" " + (step.chain ? "chain" : "sound") + ". " + blurb.upToFirstOccurrenceOf (". ", true, false).trim()
             + (proc.isFitPending() ? " Its thresholds settle to your level over the next few seconds of playing." : ""));
    juce::ignoreUnused (result);
    return true;
}

// The middle of a mix pass. The listening is done: what it found goes in (the faults in this track itself, at full
// strength), the compressor is set if it is not working yet, and Finish starts measuring the result.
void Assistant::mixAfterListening()
{
    listening = false;
    juce::String status;
    auto found = proc.analyse (status);
    juce::StringArray eqMoves, other;
    std::vector<Suggestion> aboutOthers;
    for (auto& s : found)
    {
        if (s.kind == Suggestion::Kind::Masking || s.kind == Suggestion::Kind::VocalRoom) { aboutOthers.push_back (s); continue; }
        proc.applySuggestion (s);
        (s.kind == Suggestion::Kind::EqBand ? eqMoves : other).add (s.title + " (" + s.action.substring (0, 1).toLowerCase() + s.action.substring (1) + ")");
    }
    findings = aboutOthers;                              // what is left is about other tracks: "make room" uses it
    if (eqMoves.isEmpty()) mixDid.add (status.isNotEmpty() && found.empty() ? "EQ: " + status : juce::String ("EQ: I measured the tone against finished vocals and found no fault that needs a cut or a lift, so the EQ is as you had it."));
    else mixDid.add ("EQ, " + juce::String (eqMoves.size()) + (eqMoves.size() == 1 ? " move: " : " moves: ") + eqMoves.joinIntoString ("; ")
                     + ". Open the EQ page to see them: a dashed line is a dynamic cut, which only works while the fault is sounding.");
    if (! other.isEmpty()) mixDid.add (other.joinIntoString ("; ") + ".");
    if (proc.getParam (ids::compEnabled) < 0.5f)
    {
        const auto comp = proc.autoCompressor();
        if (comp.isNotEmpty()) mixDid.add ("Compressor: " + comp);
    }
    else mixDid.add ("Compressor: already working, so I left it as it is set.");
    if (! aboutOthers.empty())
        mixDid.add (juce::String ((int) aboutOthers.size()) + (aboutOthers.size() == 1 ? " finding is" : " findings are")
                    + " about another track covering this one (" + aboutOthers.front().title + "). Say \"make room in the beat\" and I will make that cut on that track's plugin.");
    const auto text = proc.startFinish();
    finishing = proc.getFinishStage() == MUProcessor::FinishStage::Listening;
    if (! finishing)
    {
        mixing = false;
        offerFrom (jobBefore, mixDid.joinIntoString (" ") + " " + text + " You are hearing it now: keep it, or put it back.", false, mixDid.joinIntoString (" ") + " " + text);
        jobBefore.clear(); mixDid.clear();
        return;
    }
    post ("Pass one done. " + mixDid.joinIntoString (" ") + " Now measuring the result for the peaks, esses, space and level: keep it playing.");
}

// ---- the session: every track with the plugin on it
void Assistant::rememberLevels()
{
    std::vector<std::pair<int, float>> now;
    for (auto& t : proc.getBus().collectTracks()) now.push_back ({ t.slot, t.trimDb });
    levelUndo.push_back (now);
    if (levelUndo.size() > 12) levelUndo.erase (levelUndo.begin());
}

juce::String Assistant::balanceSession()
{
    auto& bus = proc.getBus();
    const auto tracks = bus.collectTracks();
    int tracksOnly = 0;
    for (auto& t : tracks) if (t.role != Role::Master) ++tracksOnly;
    if (tracksOnly < 2)
        return "Balancing sets the tracks against each other, so it needs the plugin on at least two of them (there is " + juce::String (tracksOnly) + " in this session). Put MU on each track you want levelled, play the song, and ask again.";
    const auto plan = bus.computePlan (proc.currentTargets());
    if (! plan.usable)
        return plan.summary.isNotEmpty() ? plan.summary : juce::String ("I could not measure the tracks yet. Play the busiest part of the song for a few seconds so every track is heard, then ask again.");
    rememberLevels();
    bus.applyPlan (plan, 1.0f);
    juce::StringArray moved;
    for (auto& m : plan.moves) if (std::abs (m.deltaDb) >= 0.1f) moved.add (m.name + " " + (m.deltaDb > 0.0f ? "+" : "") + juce::String (m.deltaDb, 1) + " dB");
    if (moved.isEmpty()) return "The levels are already where a balanced mix of these tracks sits, so I moved nothing. " + plan.summary;
    return "Levels set across " + juce::String ((int) plan.moves.size()) + " tracks, each on its own plugin's Level trim: " + moved.joinIntoString ("; ") + ". " + plan.summary
         + " The Overview page shows every track. Say \"put the levels back\" to undo.";
}

juce::String Assistant::levelsBack()
{
    if (levelUndo.empty()) return "I have not moved any levels from here, so there is nothing to put back.";
    auto& bus = proc.getBus();
    int n = 0;
    for (auto& [slot, trim] : levelUndo.back()) if (auto* c = bus.clientAt (slot)) { if (std::abs (c->getTrimDb() - trim) > 0.01f) ++n; c->setTrimDb (trim); }
    levelUndo.pop_back();
    return n == 0 ? juce::String ("The levels were already as they were.") : "Levels put back on " + juce::String (n) + (n == 1 ? " track." : " tracks.");
}

// A request about another track. Its level is moved from here; anything else is read by MU-01 on that track.
juce::String Assistant::onTrack (const Step& step)
{
    auto& bus = proc.getBus();
    const int role = roleOfTrackWord (step.name);
    std::vector<TrackInfo> named, byRole;
    for (auto& t : bus.collectTracks())
    {
        if (t.slot == proc.getSlot()) continue;
        if (t.name.containsIgnoreCase (step.name)) named.push_back (t);
        if ((int) t.role == role) byRole.push_back (t);
    }
    const auto& targets = named.empty() ? byRole : named;
    if (targets.empty())
        return "There is no " + step.name + " track with the plugin on it in this session, so I cannot reach it. Put MU on that track (and set what it is on the Master page) and ask again.";

    // what is being asked of it: the track's own name taken out ("the bass" is not a request for more bass), then
    // read without looking for track names again
    const juce::String request (std::regex_replace (std::regex_replace (" " + step.text.toStdString() + " ", Rx (kTrack), " "), Rx ("\\b(the|my) (lead vocals?|vocals?|voice)\\b"), " "));
    const auto ask = read (request, proc.commands.catalogue(), false, false, false);
    bool levelOnly = ! ask.steps.empty();
    float db = 0.0f;
    for (auto& st : ask.steps)
    {
        if (st.kind != Step::Kind::Shape) { levelOnly = false; break; }
        for (auto& m : st.moves) { if (m.what != "level") levelOnly = false; else db += 2.5f * m.amount * (float) m.dir; }
    }
    const auto text = normalise (step.text);
    if (! levelOnly && ask.steps.empty() && has (text, "\\b(up|turn up|bring up)\\b")) { levelOnly = true; db = 2.5f * amountOf (text); }
    if (! levelOnly && ask.steps.empty() && has (text, "\\b(down|turn down|bring down)\\b")) { levelOnly = true; db = -2.5f * amountOf (text); }

    juce::StringArray done;
    if (levelOnly && std::abs (db) > 0.05f)
    {
        rememberLevels();
        for (auto& t : targets)
            if (auto* c = bus.clientAt (t.slot))
            {
                const float next = juce::jlimit (-24.0f, 24.0f, c->getTrimDb() + db);
                c->setTrimDb (next);
                done.add (t.name + " " + (db > 0.0f ? "+" : "") + juce::String (db, 1) + " dB (its trim is now " + (next > 0.0f ? "+" : "") + juce::String (next, 1) + " dB)");
            }
        return done.joinIntoString ("; ") + ". That is the Level trim on that track's own plugin. Say \"put the levels back\" to undo.";
    }
    for (auto& t : targets)
        if (auto* c = bus.clientAt (t.slot))
        {
            const auto said = c->askFromElsewhere (request, proc.getDisplayName());
            done.add (said.isNotEmpty() ? "On \"" + t.name + "\": " + said : "I did not follow what to change on \"" + t.name + "\". Try \"more rumble on the bass\", \"make the kick louder\", \"brighter hats\".");
        }
    return done.joinIntoString (" ") + " Those changes are on that track's plugin: its own Undo takes them back.";
}

juce::String Assistant::sayFromElsewhere (const juce::String& typed, const juce::String& from)
{
    // only what can be done at once: a change in feel, a setting, a sound, a one-press job. Nothing that has to
    // listen first, and nothing left waiting for a decision on a plugin nobody is looking at.
    const auto reading = read (typed, proc.commands.catalogue(), false, false, false);
    if (offerToken != 0) keep();
    const auto before = proc.commands.capture();
    juce::StringArray notes, did;
    for (auto& step : reading.steps)
    {
        if (step.kind == Step::Kind::Shape) { for (auto& m : step.moves) if (shape (m, notes)) did.add (describe (m)); }
        else if (step.kind == Step::Kind::Set) { const auto plan = proc.commands.check (step.commands); if (plan.error.isEmpty() && ! plan.changes.empty()) proc.commands.put (plan); }
        else if (step.kind == Step::Kind::Sound) loadSound (step, did, notes);
        else if (step.kind == Step::Kind::Action)
        {
            if (step.name == "comp.auto") proc.autoCompressor(); else if (step.name == "reverb.fit") proc.fitReverb(); else if (step.name == "tone.fit") proc.fitTone(); else if (step.name == "eq.reset") proc.resetEQ();
        }
    }
    const auto plan = proc.commands.record (before, "Asked from " + from + ": " + typed.trim().substring (0, 60));
    if (plan.changes.empty()) return {};
    Turn t; t.text = "Changed from \"" + from + "\": " + typed.trim(); t.lines = plan.summary;
    talk.push_back (t); touch();
    return plan.summary.joinIntoString ("; ");
}

// Other tracks covering this one. The cut is made on the other track's plugin, where its own Undo takes it back.
juce::String Assistant::makeRoom()
{
    std::vector<Suggestion> mine;
    for (auto& s : findings) if (s.kind == Suggestion::Kind::Masking || s.kind == Suggestion::Kind::VocalRoom) mine.push_back (s);
    if (mine.empty())
    {
        juce::String status;
        for (auto& s : proc.analyse (status)) if (s.kind == Suggestion::Kind::Masking || s.kind == Suggestion::Kind::VocalRoom) mine.push_back (s);
    }
    if (mine.empty())
        return "I have not measured another track covering this one. That needs the plugin on the beat (or the track in the way) as well as on this vocal, and the song playing: then say \"analyse my vocal\" and ask me again.";
    juce::StringArray done;
    for (auto& s : mine) { const auto said = proc.applySuggestion (s); done.add (s.action.isNotEmpty() ? s.action : said); }
    findings.erase (std::remove_if (findings.begin(), findings.end(), [] (const Suggestion& s) { return s.kind == Suggestion::Kind::Masking || s.kind == Suggestion::Kind::VocalRoom; }), findings.end());
    return "Room made for this vocal: " + done.joinIntoString ("; ") + ". Those cuts are on the other track's plugin, not this one, and they are dynamic: they only open while that track is loud there. To take one back, open that track's plugin and press Undo.";
}

// Finish and mastering listen for a while before they change anything. When they are done, everything they changed
// becomes one offer, the same as any other change: heard at once, compared, kept or put back.
// ---- Smart Stutter
bool Assistant::aboutStutter (const juce::String& text, bool recently)
{
    const auto c = normalise (text);
    if (has (c, "\\bstutter")) return true;
    if (! recently) return false;
    return has (c, "\\b(repeats?|repetitions?)\\b") || has (c, "\\b(fade|fades|fading) (it |them )?in\\b")
        || has (c, "\\b(it|them|that)\\b.*\\b(faster|slower|quicker|backwards|in reverse|reversed|left|right|rise|fall|climb|choppier|tighter|smoother|speed up)\\b")
        || has (c, "\\b(first|second|third|fourth|fifth|last|next) (word|sound|syllable|one)\\b")
        || has (c, "\\b(let me hear|play) (it|that|them)\\b") || has (c, "\\b(sixteenth|eighth|thirty.?second|16th|8th|32nd|triplet)s?( notes?)?\\b");
}

Assistant::StutterAsk Assistant::readStutter (const juce::String& text, StutterSettings& s)
{
    StutterAsk ask;
    const auto c = normalise (text);
    if (has (c, "\\b(remove|clear|delete|get rid of|lose|no more|take (off|away|out))\\b")) { ask.remove = true; return ask; }
    if (has (c, "\\b(turn|switch) (it |that |the stutter )?off\\b") || has (c, "\\bstutter off\\b")) { s.on = false; ask.changed = true; ask.did.add ("switched off"); return ask; }
    if (has (c, "\\b(turn|switch) (it |that |the stutter )?(back )?on\\b") || has (c, "\\bstutter (back )?on $")) { s.on = true; ask.changed = true; ask.did.add ("switched on"); }

    static const char* ordinals[] = { "first", "second", "third", "fourth", "fifth", "sixth" };
    for (int i = 0; i < 6; ++i)
        if (has (c, (std::string ("\\b") + ordinals[i] + " (word|sound|syllable|one)\\b").c_str())) ask.word = i;
    if (has (c, "\\b(last|final) (word|sound|syllable|one)\\b")) ask.word = -1;
    ask.capture = has (c, "\\b(capture|record|listen|new phrase|another (phrase|word|part)|different (phrase|word|part)|start again|again from)\\b");
    ask.hear = has (c, "\\b(let me hear|hear|play|audition|preview)\\b") && ! has (c, "\\b(create|make|add|put|build)\\b");

    auto set = [&] (const juce::String& what) { ask.changed = true; ask.did.add (what); };
    // fading in
    if (has (c, "\\b(no fade|without (a |the )?fade|do(n't| not) fade|(same|full|one) (level|volume)|all (at )?(the )?same (level|volume))\\b")) { s.fadeIn = 0.0f; set ("every repeat at the same level"); }
    else if (has (c, "\\b(fade|fades|fading|faded) (it |them )?in\\b") || has (c, "\\b(gradually|build(s|ing)? up|swell|grow(s|ing)?|get(s|ting)? louder|creep(s)? in)\\b"))
    { s.fadeIn = has (c, kSlight) ? 0.5f : 1.0f; set ("the repeats grow from quiet to full"); }
    // speeding up
    if (has (c, "\\b(even|steady|same speed|do(n't| not) speed|no speed ?up|straight)\\b")) { s.speedUp = 0.0f; set ("evenly spaced"); }
    else if (has (c, "\\b(last|end|final|later)\\b.*\\b(faster|quicker|speed)") || has (c, "\\b(speeds? up|speeding up|accelerat\\w*|gets? faster|faster and faster|roll)\\b"))
    { s.speedUp = has (c, kSlight) ? 0.5f : 1.0f; set (s.speedUp > 0.75f ? "a roll: the later steps played twice, then four times as fast, in the same time" : "the last steps played twice as fast"); }
    else if (has (c, "\\b(faster|quicker)\\b")) { s.stepBeats = juce::jmax (1.0f / 32.0f, s.stepBeats * 0.5f); set ("each repeat half as long"); }
    else if (has (c, "\\bslower\\b")) { s.stepBeats = juce::jmin (2.0f, s.stepBeats * 2.0f); set ("each repeat twice as long"); }
    // left and right
    if (has (c, "\\b(centre|center|middle|mono|no pan(ning)?)\\b")) { s.spread = 0.0f; set ("in the centre"); }
    else if (has (c, "\\bleft\\b.*\\bright\\b") || has (c, "\\bright\\b.*\\bleft\\b") || has (c, "\\b(side to side|ping ?pong|pan(ned|ning|s)?|bounc\\w*|wide|stereo)\\b"))
    { s.spread = has (c, kSlight) ? 0.5f : 1.0f; set ("the repeats alternate left and right, starting on the left"); }
    // backwards
    if (has (c, "\\b(forwards?|normal way|not (reversed|backwards)|un-?reverse)\\b")) { s.reverse = false; set ("played forwards"); }
    else if (has (c, "\\b(revers\\w*|backwards?)\\b")) { s.reverse = true; set ("the repeats played backwards"); }
    // pitch
    if (has (c, "\\b(no pitch|same pitch|flat|without (the )?pitch)\\b")) { s.pitchRise = 0.0f; set ("at the word's own pitch"); }
    else if (has (c, "\\bpitch\\w* (it |them )?(up|rise|rising|climb\\w*)\\b") || has (c, "\\b(ris(e|es|ing)|climb(s|ing)?)\\b")) { s.pitchRise = -7.0f; set ("starting a fifth below and climbing to the word"); }
    else if (has (c, "\\bpitch\\w* (it |them )?(down|fall\\w*|drop\\w*)\\b") || has (c, "\\b(fall(s|ing)?|drop(s|ping)?) (in pitch|down)\\b")) { s.pitchRise = 7.0f; set ("starting a fifth above and falling to the word"); }
    // how many, and how long
    {
        static const char* numbers[] = { "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve" };
        std::smatch m;
        if (std::regex_search (c, m, Rx ("\\b(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (repeats?|times|repetitions?|stutters)\\b")))
        {
            int n = 0;
            const auto w = m[1].str();
            if (std::isdigit ((unsigned char) w[0])) n = std::atoi (w.c_str());
            else for (int i = 0; i < 12; ++i) if (w == numbers[i]) n = i + 1;
            if (n >= 1) { s.repeats = juce::jlimit (1, 16, n); set (juce::String (s.repeats) + (s.repeats == 1 ? " step" : " steps") + " long"); }
        }
        else if (has (c, "\\b(more|extra|another) (repeats?|repetitions?)\\b") || has (c, "\\blonger\\b")) { s.repeats = juce::jmin (16, s.repeats + 2); set (juce::String (s.repeats) + " steps long"); }
        else if (has (c, "\\b(fewer|less) (repeats?|repetitions?)\\b") || has (c, "\\bshorter\\b")) { s.repeats = juce::jmax (1, s.repeats - 2); set (juce::String (s.repeats) + (s.repeats == 1 ? " step" : " steps") + " long"); }
    }
    {
        float beats = 0.0f; const char* name = "";
        if (has (c, "\\b(thirty.?second|32nd|1/32)")) { beats = 0.125f; name = "thirty-second notes"; }
        else if (has (c, "\\b(sixteenth|16th|1/16)")) { beats = 0.25f; name = "sixteenth notes"; }
        else if (has (c, "\\b(eighth|8th|1/8)")) { beats = 0.5f; name = "eighth notes"; }
        else if (has (c, "\\b(quarter notes?|1/4|on the beat|every beat)")) { beats = 1.0f; name = "quarter notes"; }
        if (beats > 0.0f) { const bool triplet = has (c, "\\btriplets?\\b"); s.stepBeats = triplet ? beats * 2.0f / 3.0f : beats; set (juce::String (name) + (triplet ? " as triplets" : "")); }
        else if (has (c, "\\btriplets?\\b")) { s.stepBeats = 1.0f / 3.0f; set ("eighth-note triplets"); }
    }
    // level and length of each repeat
    if (! has (c, "\\bget(s|ting)? louder\\b"))
    {
        if (has (c, "\\b(louder|turn (it|them|the stutter) up|more volume)\\b")) { s.levelDb = juce::jmin (6.0f, s.levelDb + 3.0f); set ("3 dB louder"); }
        else if (has (c, "\\b(quieter|softer|turn (it|them|the stutter) down|less volume|too loud)\\b")) { s.levelDb = juce::jmax (-24.0f, s.levelDb - 3.0f); set ("3 dB quieter"); }
    }
    if (has (c, "\\b(choppier|choppy|tighter|staccato|clipped|gated)\\b")) { s.gate = 0.5f; set ("each repeat cut to half its step"); }
    else if (has (c, "\\b(smoother|smooth|legato|joined|fuller)\\b")) { s.gate = 1.0f; set ("each repeat running into the next"); }
    return ask;
}

juce::String Assistant::doStutter (const juce::String& text)
{
    auto settings = proc.getStutter().settings();
    const auto ask = readStutter (text, settings);
    auto& st = proc.getStutter();
    if (ask.remove) { stutterAsked = false; return proc.stutterClear(); }
    if (st.isCapturing())
    {
        if (has (normalise (text), "\\b(stop|that's it|thats it|done|enough|got it)\\b")) { proc.stutterStop(); return "Stopped listening. One moment."; }
        return "I am still listening to the phrase. Stop the song when it has passed, and I will build the stutter.";
    }
    const bool make = has (normalise (text), "\\b(create|make|add|put|build|give|do|want|need|try)\\b.*\\bstutter") || has (normalise (text), "\\bstutter (on|the|my|this|that)\\b");
    juce::StringArray said;
    if (ask.changed) proc.stutterSet (settings);                    // kept even before there is a phrase, so "a stutter that fades in" works in one sentence
    if (ask.capture || ((make || ask.word != -2) && ! st.hasCapture() && ! st.hasSlice()))
    {
        stutterAsked = true; stutterSeen = proc.getStutterNoteCount();
        jobStarted = juce::Time::getMillisecondCounter();
        said.add (proc.stutterCapture (ask.word == -2 ? 0 : ask.word).replace ("Listening.", "I need to hear the phrase first, so I am listening now."));
        if (ask.changed) said.add ("It will have: " + ask.did.joinIntoString ("; ") + ".");
        return said.joinIntoString (" ");
    }
    if (ask.word != -2 || (make && ! st.hasSlice()))
    {
        if (! st.hasCapture()) return "I only kept the one sound from the phrase I heard before. Say \"capture a new phrase\" and play the part of the song you want, and I can pick any word in it.";
        said.add (proc.stutterChooseWord (ask.word == -2 ? 0 : ask.word));
    }
    else if (ask.changed)
    {
        if (! st.hasSlice()) return "Kept for the stutter: " + ask.did.joinIntoString ("; ") + ". There is no phrase yet: say \"create a stutter\" and play the part of the song you want.";
        said.add ("Stutter changed: " + ask.did.joinIntoString ("; ") + ". " + proc.stutterSet (settings));
    }
    else if (make && st.hasSlice())
    {
        settings.on = true;
        said.add ("The stutter is on. " + proc.stutterSet (settings) + " Say \"capture a new phrase\" to put it somewhere else.");
    }
    if (ask.hear && st.hasSlice()) { st.audition(); said.add ("Playing the run once now."); }
    if (said.isEmpty())
        return "With the stutter I can: pick the first, second or last sound of the phrase; fade the repeats in; speed up the last ones; send them left and right; play them backwards; "
               "glide the pitch up or down to the word; change how many there are and how long each is (eighth, sixteenth, thirty-second notes, triplets); play it once; or remove it.";
    return said.joinIntoString (" ");
}

void Assistant::jobTick()
{
    if (stutterAsked && proc.getStutterNoteCount() != stutterSeen)
    {
        stutterAsked = false; stutterSeen = proc.getStutterNoteCount();
        stutterTalked = juce::jmax ((juce::uint32) 1, juce::Time::getMillisecondCounter());
        post (proc.getStutterNote());
    }
    else if (stutterAsked && juce::Time::getMillisecondCounter() - jobStarted > 120000)
    {
        stutterAsked = false;
        proc.stutterStop();
        post ("I stopped listening for the stutter: nothing played for two minutes. Ask again when the song is ready to play.");
    }

    const auto elapsed = juce::Time::getMillisecondCounter() - jobStarted;
    if (finishing)
    {
        const auto stage = proc.getFinishStage();
        if (stage == MUProcessor::FinishStage::Done || stage == MUProcessor::FinishStage::Idle)
        {
            finishing = false;
            juce::StringArray text; text.addLines (proc.getFinishText()); text.removeEmptyStrings();
            auto said = text.joinIntoString (" ");
            if (mixing) said = ("Mixed. " + mixDid.joinIntoString (" ") + " Then, measured on the result: " + said).trim();
            mixing = false; mixDid.clear();
            offerFrom (jobBefore, (said.isNotEmpty() ? said : juce::String ("Mixed.")) + " You are hearing it now: keep it, or put it back.", false,
                       said.isNotEmpty() ? said : juce::String ("I stopped before changing anything."));
            jobBefore.clear();
        }
        else if (elapsed > 150000) { finishing = false; mixing = false; mixDid.clear(); proc.cancelFinish(); post ("I did not hear enough of the track to mix it. Start the song where this track is playing and ask me again."); }
    }
    if (mastering)
    {
        const auto stage = proc.getMasterStage();
        if (! masterDecided && stage == MUProcessor::MasterStage::Listening && proc.masteringSeconds() >= MUProcessor::kMasterMinSeconds + 5.0f)
        {
            masterDecided = true;
            post (proc.finishMastering());
        }
        else if (stage == MUProcessor::MasterStage::Done || (stage == MUProcessor::MasterStage::Idle))
        {
            mastering = false;
            const auto report = proc.masterText ("processing");
            offerFrom (jobBefore, "Mastered. You are hearing it now: keep it, or put it back. The Master page has the full report.", false, "I stopped before changing anything.");
            if (offerToken != 0 && ! report.isEmpty()) { talk.back().lines = report; touch(); }
            jobBefore.clear();
        }
        else if (! masterDecided && elapsed > 180000) { mastering = false; proc.cancelMastering(); post ("I did not hear enough of the song to master it: I need 25 seconds of its loudest part. Start the song and ask me again."); }
    }
}

void Assistant::finishListening()
{
    listening = false;
    juce::String status;
    findings = proc.analyse (status);
    if (findings.empty())
    {
        post (status.isNotEmpty() ? status : juce::String ("I listened and nothing stood out against what a finished track of this kind usually measures. If something still sounds wrong to you, tell me what you hear."));
        return;
    }
    juce::StringArray lines;
    for (auto& s : findings) lines.add (s.title + ". " + s.why + (s.action.isNotEmpty() ? " Suggested: " + s.action + "." : juce::String()));
    post ("Here is what I measured on \"" + proc.getDisplayName() + "\" (" + juce::String (lines.size()) + (lines.size() == 1 ? " thing" : " things")
              + "). Say \"make those changes\" and I will put them in so you can hear them; add \"keep it natural\" for a lighter touch.", false, lines);
}

void Assistant::tick()
{
    if (finishing || mastering || stutterAsked) jobTick();
    if (listening)
    {
        const auto elapsed = juce::Time::getMillisecondCounter() - listenStarted;
        if (proc.listenedSeconds() >= MUProcessor::kListenSeconds || elapsed > 24000) { if (mixing) mixAfterListening(); else finishListening(); }
    }
    if (waiting)
    {
        const auto st = proc.getAI().getStatus();
        const auto elapsed = juce::Time::getMillisecondCounter() - askedAt;
        if (! st.busy && st.answerId != askedAnswerId)
        {
            waiting = false;
            auto reading = readModel (st.answer, proc.commands.commandIds());
            if (st.answer.isEmpty() || ! reading.sure) run (fallback, false);
            else { reading.question = fallback.question; run (reading, true); }
        }
        else if (elapsed > 150000) { waiting = false; run (fallback, false); }
    }
    if (offerToken != 0)
    {
        // the offer can be ended from outside the conversation (Undo in the header, another request to the command system)
        if (proc.commands.pendingPlan (offerToken) == nullptr) settle (3);
        else { const bool heard = proc.commands.previewing() == offerToken; if (heard != offerHeard) { offerHeard = heard; touch(); } }
    }
}

juce::String Assistant::prompt() const
{
    juce::String p;
    p << "You are MU-01, the assistant inside the Musically Unorthodox vocal plugin. You are talking to a music student about the one track this plugin is on.\n"
         "Reply with one JSON object: \"steps\" (what to do, in order) and \"say\" (one or two short plain sentences to the student).\n"
         "STEPS\n"
         "{\"do\":\"analyse\"}: listen to the track and measure it. Use it when asked what could be better and FINDINGS says none yet.\n"
         "{\"do\":\"apply_findings\",\"strength\":\"gentle|normal|firm\"}: put the FINDINGS in. \"keep it natural\" or \"subtle\" means gentle.\n"
         "{\"do\":\"shape\",\"moves\":[{\"what\":...,\"dir\":\"more|less\",\"amount\":\"slightly|some|a lot\"}]}: a change in feel, from where the sound is now. what is one of: "
      << shapeNames().joinIntoString (", ") << ". For a fault (harshness, mud, boxiness, nasal, boom, sibilance) dir is \"less\". \"drier\" is less reverb, \"darker\" is less brightness.\n"
         "{\"do\":\"set\",\"commands\":[{\"do\":\"comp.set\",\"ratio\":4}]}: an exact setting, only when the student gives the number or names the choice.\n"
         "{\"do\":\"keep\"}: the student is happy with the OFFER. {\"do\":\"put_back\"}: they are not. {\"do\":\"undo\"}: take back the last kept change.\n"
         "{\"do\":\"sound\",\"sound\":...}: load a complete sound when the student describes one (a style, an effect, a kind of vocal). One of: " << soundNames().joinIntoString (", ") << ".\n"
         "{\"do\":\"finish\"}: mix this track for them: it analyses the track, puts in corrective EQ, sets the compressor, then the peaks, esses, space and level (asked to mix it, finish it, or make it sound good or professional). {\"do\":\"master\"}: master the song (only on the master track).\n"
         "{\"do\":\"balance\"}: set the level of every track that has the plugin on it against the others (asked to balance, level everything, or make things sit right).\n"
         "{\"do\":\"room\"}: the beat or another track is covering this vocal: make a dynamic cut for it on that track's plugin (needs FINDINGS that name the other track).\n"
         "{\"do\":\"action\",\"action\":...}: comp.auto sets the compressor for this track, key.find finds the song's key, reverb.fit fits the reverb to the song, tone.fit fits the EQ to this voice, eq.reset flattens the EQ.\n"
         "{\"do\":\"answer\"}: nothing to change, just say something.\n"
         "Be decisive: when the student asks for a sound, a feeling or a fix, choose steps that change it. Only use answer alone for a real question.\n"
         "RULES\n"
         "Changes add to how the track is set now: never reset anything, and change only what was asked for. If the student likes the OFFER and asks for more, use keep first and then the new step.\n"
         "Only state a number that appears below. Never claim to have heard or measured anything that is not below. If you do not know, say so and suggest analysing.\n"
         "Do not describe the steps in \"say\"; the plugin lists the exact changes itself.\n\n"
         "COMMANDS FOR \"set\"\n" << proc.commands.catalogueText()
      << "\nSETTINGS NOW\n" << proc.commands.settingsText()
      << "\n" << proc.tutorTrackNotes() << "\n";
    if (context.isNotEmpty()) p << "\nON SCREEN NOW (the student may be asking about this)\n" << context << "\n";
    p << "\nFINDINGS\n";
    if (findings.empty()) p << "none yet\n";
    else for (auto& s : findings) p << "- " << s.title << ": " << s.action << "\n";
    p << "\nOFFER\n";
    if (offerToken == 0) p << "none\n";
    else if (auto* plan = proc.commands.pendingPlan (offerToken)) p << "being heard now, not kept yet: " << plan->summary.joinIntoString ("; ") << "\n";
    return p;
}

juce::var Assistant::state() const
{
    juce::Array<juce::var> list;
    for (auto& t : talk)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("you", t.you); o->setProperty ("text", t.text);
        if (! t.lines.isEmpty()) { juce::Array<juce::var> lines; for (auto& l : t.lines) lines.add (l); o->setProperty ("lines", lines); }
        if (t.token != 0) { o->setProperty ("token", t.token); o->setProperty ("state", t.state); }
        if (t.model) o->setProperty ("model", true);
        list.add (o);
    }
    const auto ai = proc.getAI().getStatus();
    auto* o = new juce::DynamicObject();
    o->setProperty ("turns", list);
    o->setProperty ("busy", waiting ? "thinking" : (listening || finishing || mastering) ? "listening" : "");
    double heard = 0.0;
    if (listening) heard = (double) proc.listenedSeconds() / (double) MUProcessor::kListenSeconds;
    else if (finishing) heard = (double) (juce::Time::getMillisecondCounter() - jobStarted) / 1000.0 / (double) (MUProcessor::kFinishListenSeconds + MUProcessor::kFinishCheckSeconds);
    else if (mastering) heard = masterDecided ? 1.0 : (double) proc.masteringSeconds() / (double) (MUProcessor::kMasterMinSeconds + 5.0f);
    o->setProperty ("listened", juce::jlimit (0.0, 1.0, heard));
    o->setProperty ("offer", offerToken);
    o->setProperty ("hearing", offerHeard);
    o->setProperty ("findings", (int) findings.size());
    o->setProperty ("model", ai.available ? ai.model : juce::String());
    o->setProperty ("version", changed);
    return o;
}
}
