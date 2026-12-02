#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include <functional>
#include <map>
#include <set>

namespace mu { class MUProcessor; }

// MU 2.0: the bridge between the audio engine and the web interface.
//
// The web page never touches the engine. It sends small messages ("calls"), each of which is checked here
// before anything happens, and it is sent small messages back ("events"). Everything in this class runs on the
// message thread: it reads the same atomics the old interface's meters read, and it changes parameters only
// through juce::ParameterAttachment, so the host sees gestures and automation exactly as it does from a knob.
//
// The class knows nothing about web views. It is handed a function that delivers an event, which is what lets
// the tests drive it without a browser.
namespace mu2
{
inline constexpr int kProtocol = 1;

// events, engine to page
namespace ev
{
    inline const juce::Identifier hello  { "mu:hello" };    // answer to "hello": versions, options, what this build can do
    inline const juce::Identifier params { "mu:params" };   // parameter descriptions (once per subscribe) and changed values
    inline const juce::Identifier frame  { "mu:frame" };    // meters, transport, tempo, pitch: many times a second
    inline const juce::Identifier eq     { "mu:eq" };       // the EQ's bands and its response curve, when they change
    inline const juce::Identifier spec   { "mu:spec" };     // the spectrum before and after the chain
    inline const juce::Identifier state  { "mu:state" };    // slow things: role, preset, assistant stages, tutor, lessons
    inline const juce::Identifier error  { "mu:error" };    // a call that was refused, and why
    inline const juce::Identifier command { "mu:command" }; // the answer to a "command" call: a plan, a result, what can be undone
    inline const juce::Identifier dyn    { "mu:dyn" };      // the Dynamics page's scope: new level and reduction points, each stage's reduction
    inline const juce::Identifier course { "mu:course" };       // the courses of the classic Learn tab, as text: sent once when asked for
    inline const juce::Identifier mastering { "mu:mastering" }; // the mastering assistant: its stage, how much it has heard, its report
    inline const juce::Identifier stutter { "mu:stutter" };     // Smart Stutter: the captured phrase, the sounds found in it, the chosen one, the settings
    inline const juce::Identifier session { "mu:session" }; // every track with the plugin on it: name, what it is, its level and trim
    inline const juce::Identifier presets { "mu:presets" }; // the answer to a "presets" call
    inline const juce::Identifier note   { "mu:note" };     // what an "action" did, in words
    inline const juce::Identifier assistant { "mu:assistant" };   // MU-01's conversation, whenever it changes
    inline const juce::Identifier practice { "mu:practice" };     // the Learn page's practice booth: where it is, what it holds
    inline const juce::Identifier bye    { "mu:bye" };      // the window is closing: the page must send nothing more
}
// the one event the page sends
inline const juce::Identifier kCall { "mu:call" };

class Bridge
{
public:
    using Emit = std::function<void (const juce::Identifier&, const juce::var&)>;

    Bridge (mu::MUProcessor&, Emit);
    ~Bridge();

    // A message from the page. Returns false (and emits mu:error) if it was refused.
    bool handle (const juce::var& message);

    // Called from the editor's timer. Sends what is due: changed parameters at once, frames at the frame rate,
    // the spectrum and the slow state less often. Sends nothing while paused.
    void tick (double dtSeconds);

    // The page is hidden or the window closed: stop sending, and close any gesture left open so the host is
    // never left believing a control is still held.
    void setPaused (bool shouldPause);
    bool isPaused() const { return paused; }
    void endAllGestures();

    // The page asks to go back to the old interface; the editor decides what that means.
    std::function<void()> onClassicRequested;
    // The page asks for a window size (0 compact, 1 standard, 2 large). A web view covers the corner a native
    // interface is dragged by, so the page offers the sizes itself.
    std::function<void (int)> onSizeRequested;

    // ---- for the tests and the diagnostics
    int subscribedCount() const { return (int) attachments.size(); }
    int openGestures() const { return (int) gesturing.size(); }
    int refusedCalls() const { return refused; }
    juce::var lastUiStats() const { return uiStats; }       // what the page last reported about its own drawing
    int uiStatsCount() const { return statsSeen; }          // how many such reports have arrived
    int framesSent() const { return sentFrames; }
    int currentFrameHz() const { return frameHz; }          // 30, or less while the page is not keeping up
    // Of all the windows open in this program, one is the lead: the one opened or touched last. Only the lead
    // is asked to draw at full rate; the others are told to draw slowly. (Message thread only.)
    bool isLead() const { return lead() == this; }
    juce::var lastProbe() const { return probe; }           // a value the page was asked to send back (the web check uses it)
    static constexpr int kCurvePoints = 96, kSpecPoints = 96, kMaxSubscriptions = 512;
    static float curveHz (int i) { return 20.0f * std::pow (1000.0f, (float) i / (float) (kCurvePoints - 1)); }

    juce::var buildHello() const;
    juce::var buildFrame() const;
    juce::var buildEq (juce::uint64* hashOut = nullptr) const;
    juce::var buildSpec() const;
    juce::var buildState() const;
    juce::var buildPresets() const;
    juce::var buildSession() const;
    juce::var buildMastering() const;
    juce::var buildStutter() const;
    juce::var buildPractice (bool withPicture) const;
    juce::String currentView() const { return view; }

private:
    struct Attached
    {
        juce::RangedAudioParameter* param = nullptr;
        std::unique_ptr<juce::ParameterAttachment> attachment;
    };
    bool refuse (const juce::String& op, const juce::String& why);
    bool subscribe (const juce::var& ids);
    bool handlePresets (const juce::var& message);
    bool handlePractice (const juce::var& message);
    void sendDyn();
    Attached* find (const juce::var& id);
    juce::var describe (juce::RangedAudioParameter&) const;
    static juce::var valueOf (juce::RangedAudioParameter&);
    void flushParams();
    static Bridge*& lead();
    static std::vector<Bridge*>& all();
    void takeLead() { lead() = this; }

    mu::MUProcessor& proc;
    Emit emit;
    std::map<juce::String, Attached> attachments;
    std::set<juce::String> gesturing, dirty;
    bool paused = false, greeted = false;
    int refused = 0;
    double sinceFrame = 0.0, sinceSpec = 0.0, sinceState = 0.0, sinceEq = 0.0, sinceSession = 1.0, sinceMastering = 1.0, sinceStutter = 1.0;
    int stutterSeen = 0;
    bool stutterWasBusy = false;
    juce::uint64 lastEqHash = 0;
    juce::String lastState;
    juce::var uiStats, probe;
    int statsSeen = 0, sentFrames = 0;
    int frameHz = 30;
    // what the page is showing: only the streams that page draws are sent
    juce::String view { "overview" };
    double sinceDyn = 0.0, sinceTalk = 0.0, sincePractice = 0.0;
    unsigned int dynSeen = 0;
    bool dynPrimed = false;
    int talkVersion = -1;
    std::unique_ptr<juce::FileChooser> chooser;       // the system's own file window, for a preset or a reference song
    void tellPresets (const juce::String& action, const juce::String& text, bool ok);
    JUCE_DECLARE_WEAK_REFERENCEABLE (Bridge)
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (Bridge)
};
}
