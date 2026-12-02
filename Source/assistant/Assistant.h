#pragma once
#include "../dsp/Stutter.h"
#include <juce_core/juce_core.h>
#include <vector>
#include "../analysis/TonalAnalysis.h"

namespace mu { class MUProcessor; }

// MU-01's side of a conversation.
//
// A sentence typed to MU-01 is turned into steps from a short, fixed list: analyse the track, put the findings
// in, shape the sound ("warmer", "less reverb"), set something exactly, keep or put back what is being heard,
// undo, or simply answer. Two things can do the turning:
//   - the plugin's own reading of the sentence, which needs nothing installed and understands the common ways
//     of asking for those things;
//   - the language model on this computer, when the tutor is installed. It is shown the track's measurements,
//     the findings and the settings as they are, and is held to a schema as it writes, so what comes back can
//     only be steps from the same list.
// Either way nothing reaches a control except through the command system, which checks every value against
// the control's own range. Every change is put in so it can be heard at once, and stays an offer until it is
// kept; another request on top of an offer adds to it instead of starting again. A measurement is only ever
// stated by the plugin, from what it measured.
//
// Message thread only.
namespace mu::assist
{
struct Move
{
    juce::String what;           // one of shapeNames()
    int dir = 1;                 // +1 more, -1 less
    float amount = 1.0f;         // 0.5 slightly, 1 some, 1.8 a lot
};

struct Step
{
    enum class Kind { Set, Shape, Analyse, ApplyFindings, Keep, PutBack, Undo, Redo, Answer,
                      Sound,      // load a complete chain or sound that was asked for by description ("drill vocal", "telephone")
                      Finish,     // listen to the track and mix it to the measured targets
                      Master,     // listen to the mix on the master and master it
                      Action,     // one of the plugin's own one-press jobs: name is comp.auto, key.find, reverb.fit, tone.fit or eq.reset
                      Again,      // the last change in feel once more (strength above 0) or partly taken back (below 0)
                      Room,       // make room for this vocal in the tracks that cover it: the cut is made on their plugins
                      Balance,    // set the level of every track that has the plugin on it, against each other
                      LevelsBack, // put those levels back as they were
                      Track };    // about another track in the song ("make the kick louder"): name is which, text is the request
    Kind kind = Kind::Answer;
    juce::var commands;          // Set: a request for the command system
    std::vector<Move> moves;     // Shape
    float strength = 1.0f;       // ApplyFindings: 0.6 gentle, 1 as found, 1.3 firm. Again: how much of the last change.
    juce::String name;           // Sound: the preset's name. Action: its id.
    bool chain = true;           // Sound: a chain preset (true) or a sound from the FX rack (false)
    juce::String text;           // Track: the request as it was typed, for the plugin on that track to read
};

struct Reading
{
    std::vector<Step> steps;
    juce::String say;            // what to say with it (the model's own words, or empty)
    bool sure = false;           // every part of the sentence was understood
    bool question = false;       // it asks something instead of asking for something
};

struct Turn
{
    bool you = false;
    juce::String text;
    juce::StringArray lines;     // findings, or what an offer changes
    int token = 0;               // the offer that came with this turn
    int state = 0;               // 0 none, 1 being heard, 2 kept, 3 put back, 4 carried into a later offer
    bool model = false;          // the language model read the sentence this answers
};

class Assistant
{
public:
    explicit Assistant (MUProcessor&);

    void say (const juce::String& text);
    void keep();
    void putBack();
    void compare (bool hearChange);          // flip between the offer and how it was, without deciding
    void clear();
    /** what the student is looking at (the lesson and step on screen), so a question can be about it */
    void setContext (const juce::String& text) { context = text; }
    void tick();                              // finishes a listening pass, collects the model's answer

    juce::var state() const;                  // the conversation, for the page
    int version() const noexcept { return changed; }
    const std::vector<Turn>& turns() const noexcept { return talk; }
    bool busy() const noexcept { return waiting || listening || finishing || mastering; }
    int offer() const noexcept { return offerToken; }
    bool hasFindings() const noexcept { return ! findings.empty(); }

    // ---- pure, covered by the tests
    static juce::StringArray shapeNames();
    /** the sounds that can be asked for by description, as "chain:Name" or "sound:Name" */
    static juce::StringArray soundNames();
    static juce::StringArray actionNames();
    /** the plugin's own reading of a sentence. catalogue is CommandCenter::catalogue(). */
    static Reading read (const juce::String& text, const juce::var& catalogue, bool haveFindings, bool haveOffer, bool otherTracks = true);
    /** which role a track word means ("808" is the bass): -1 when the word names no kind of track */
    static int roleOfTrackWord (const juce::String& word);

    // ---- the session: every track that has the plugin on it
    juce::String balanceSession();            // sets every track's level against the others; returns what moved
    juce::String levelsBack();                // the levels as they were before the last change made from here
    /** a request from another track's plugin about this one: carried out and added to this track's undo */
    juce::String sayFromElsewhere (const juce::String& text, const juce::String& from);
    /** what the model wrote, checked: unknown steps and shapes are dropped, nothing here touches a control */
    static Reading readModel (const juce::String& json, const juce::StringArray& commandIds);
    /** true when the sentence is about Smart Stutter. recently: a stutter was being talked about a moment ago,
        so "make it fade in" and "make the last repeats faster" are about it too. */
    static bool aboutStutter (const juce::String& text, bool recently);
    /** what a stutter sentence asks for, applied to these settings. Returns what changed, in words. For the tests. */
    struct StutterAsk { int word = -2; bool capture = false, remove = false, hear = false, changed = false; juce::StringArray did; };
    static StutterAsk readStutter (const juce::String& text, StutterSettings& settings);
    static juce::String schema (const juce::StringArray& commandIds);
    juce::String prompt() const;              // everything the model is told before it reads a sentence

private:
    void run (const Reading&, bool fromModel);
    void post (const juce::String& text, bool model = false, const juce::StringArray& lines = {}, int token = 0, int state = 0);
    void offerFrom (const std::vector<float>& before, const juce::String& lead, bool fromModel, const juce::String& ifNothingChanged = {});
    bool loadSound (const Step&, juce::StringArray& did, juce::StringArray& notes);
    void jobTick();
    void mixAfterListening();                 // the middle of a mix pass: the findings go in, then Finish takes over
    juce::String makeRoom();
    juce::String doStutter (const juce::String& text);
    bool stutterAsked = false;                // a capture was started from here: its result is said when it arrives
    int stutterSeen = 0;
    juce::uint32 stutterTalked = 0;           // when a stutter was last talked about
    juce::String onTrack (const Step&);       // a request about another track: its level is moved here, anything else is read there
    void rememberLevels();
    std::vector<std::vector<std::pair<int, float>>> levelUndo;     // each track's trim before a change made from here                  // applies the findings about other tracks covering this one                           // Finish and mastering take a while: this collects them when they are done
    void settle (int state);                  // the open offer is kept (2) or put back (3)
    bool shape (const Move&, juce::StringArray& notes);
    void finishListening();
    void touch() noexcept { ++changed; }

    MUProcessor& proc;
    std::vector<Turn> talk;
    std::vector<Suggestion> findings;
    std::vector<float> offerBefore;           // how every control stood before the open offer
    int offerToken = 0;
    bool offerHeard = true;
    bool listening = false, waiting = false;
    bool finishing = false, mastering = false, masterDecided = false;
    bool mixing = false;                      // a full mix pass: analyse, corrective EQ, compressor, then Finish
    juce::StringArray mixDid;                 // what the mix pass did, stage by stage, in sentences
    juce::uint32 jobStarted = 0;
    std::vector<float> jobBefore;             // how every control stood before Finish or mastering began
    std::vector<Move> lastMoves;              // the last change in feel, for "more" and "too much"
    juce::uint32 listenStarted = 0, askedAt = 0;
    int askedAnswerId = 0;
    juce::String askedText, context;
    Reading fallback;                         // the plugin's own reading of the sentence the model is thinking about
    int changed = 1;
};
}
