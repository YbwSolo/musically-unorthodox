#pragma once
#include <juce_audio_processors/juce_audio_processors.h>

// The one doorway through which anything other than a hand on a control changes the plugin's settings:
// MU-01 answering a request, an assistant, a lesson demonstrating a technique.
//
// Nothing that comes through here is trusted. A request is a list of named commands with named arguments.
// Only the commands in the catalogue exist; each argument is tied to one real parameter and checked against
// that parameter's own range and choices. A request that fails any check changes nothing at all.
// A request that passes becomes a plan: the exact list of changes, in words. A plan can be auditioned and
// taken back, or kept; a kept plan is one step of undo. There is no way to run code, reach a parameter that
// is not in the catalogue, or set a value outside its range, whatever the request says.
//
// Message thread only.
namespace mu::cmd
{
struct Change
{
    juce::String paramId, label;      // "compThreshold", "Compressor threshold"
    float from = 0.0f, to = 0.0f;     // in the parameter's own units
    juce::String fromText, toText;    // as the plugin shows them
};

struct Plan
{
    int token = 0;                    // 0 = the request was refused
    juce::String error;               // why, in words, when it was refused
    std::vector<Change> changes;
    juce::StringArray summary;        // one line per change
    juce::String title;               // what the whole thing was, when it has a name ("Preset: Clean rap vocal")
    bool ok() const noexcept { return token != 0; }
};

class CommandCenter
{
public:
    explicit CommandCenter (juce::AudioProcessorValueTreeState& state);

    /** Every command: its name, what it is for, and each argument with its type, range, unit and choices.
        This is what a language model is shown, and all it is shown. */
    juce::var catalogue() const;

    /** Check a request ([{ "do": "comp.set", "threshold": -24, "ratio": 4 }, ...]) and work out what it would
        change. Nothing is changed. A refused request gives a plan with no token and the reason. */
    Plan plan (const juce::var& request);

    /** The checking alone: what the request would change from how things are at this moment. Registers nothing
        and changes nothing; an empty error means it passed. `put` writes a checked plan's changes as they are. */
    Plan check (const juce::var& request) const;
    void put (const Plan& checked);

    bool preview (int token, bool on);       // hear the plan, or go back to how it was
    bool apply (int token);                  // keep it: one step of undo
    void discard (int token);                // forget it (going back first if it was being heard)

    bool canUndo() const noexcept { return ! undoStack.empty(); }
    /** drops the undo and redo history without touching any control (the tests start from a known history) */
    void forgetHistory() { undoStack.clear(); redoStack.clear(); }
    bool canRedo() const noexcept { return ! redoStack.empty(); }
    /** Everything a larger action changed, made into a plan after the fact. Take a snapshot, let the action run
        (a preset loading, analysis fixes being put in), then:
        adopt  - the changes stay in place as a plan that is being heard: keep it or put it back
        record - the changes stay in place and are one step of undo straight away */
    std::vector<float> capture() const;
    Plan adopt (const std::vector<float>& before, const juce::String& title = {});
    Plan record (const std::vector<float>& before, const juce::String& title = {});
    const Plan* pendingPlan (int token) const;
    /** the catalogue in a few lines of text: command names and their settings, for a language model's prompt */
    juce::String catalogueText() const;
    /** where the main settings are now, as one line per tool that is switched on */
    juce::String settingsText() const;
    juce::StringArray commandIds() const;

    juce::String undo();                     // returns what was undone, in words ("" if nothing)
    juce::String redo();
    int previewing() const noexcept { return heard; }
    juce::StringArray missingParameters() const { return missing; }     // catalogue entries with no parameter behind them (a bug if not empty)

private:
    struct Arg { juce::String name, paramSuffix, help; };
    struct Command { juce::String id, title, about; bool banded = false; std::vector<Arg> args; };

    juce::AudioProcessorValueTreeState& apvts;
    std::vector<Command> commands;
    juce::StringArray missing;
    std::vector<Plan> pending;
    std::vector<Plan> undoStack, redoStack;
    int nextToken = 1, heard = 0;

    juce::RangedAudioParameter* param (const Command& c, const Arg& a, int band) const;
    bool readValue (juce::RangedAudioParameter& p, const juce::var& given, float& out, juce::String& why) const;
    void write (const std::vector<Change>& changes, bool forward);
    Plan* find (int token);
    Plan diff (const std::vector<float>& before, const juce::String& title) const;
    static juce::var describe (juce::RangedAudioParameter& p);
};
}
