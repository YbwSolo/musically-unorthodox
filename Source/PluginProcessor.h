#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <map>
#include "dsp/Stutter.h"
#include "state/FxOrder.h"
#include "state/ParameterIDs.h"
#include "state/ParameterLayout.h"
#include "state/ChainPresets.h"
#include "command/CommandCenter.h"
#include "dsp/LoudnessMeter.h"
#include "dsp/SpectrumAnalyzer.h"
#include "dsp/EQEngine.h"
#include "dsp/Compressor.h"
#include "dsp/Gate.h"
#include "dsp/DeEsser.h"
#include "dsp/Smoother.h"
#include "dsp/Saturator.h"
#include "dsp/PeakTamer.h"
#include "learn/LessonSound.h"
#include "dsp/VocalProbe.h"
#include "analysis/VocalReference.h"
#include "dsp/Rider.h"
#include "dsp/StereoTool.h"
#include "dsp/Maximizer.h"
#include "dsp/VocalSpace.h"
#include "dsp/RoleDetector.h"
#include "dsp/History.h"
#include "analysis/TonalAnalysis.h"
#include "analysis/MasterEngine.h"
#include "dsp/Clipper.h"
#include "session/SessionBus.h"
#include "dsp/Tuner.h"
#include "dsp/Doubler.h"
#include "dsp/Reverb.h"
#include "dsp/Echo.h"
#include "dsp/PitchFX.h"
#include "dsp/ColourFX.h"
#include "dsp/PeakGuard.h"
#include "dsp/LevelProbe.h"
#include "dsp/KeyFinder.h"
#include "dsp/TempoDetector.h"
#include "dsp/TuneGraph.h"
#include "analysis/ReverbAdvisor.h"
#include "state/ModulePresets.h"
#include "state/UserPresets.h"
#include "learn/PracticeBooth.h"
#include "assistant/Assistant.h"
#include "update/Updater.h"
#include "ai/LocalAI.h"
#include "state/LocalSettings.h"

namespace mu
{
// What the output carries. The delta modes let you hear only what a module is changing.
enum class Listen : int { Normal = 0, EqDelta, SmoothDelta };

// Listening checks on the master: how the mix sounds on other speakers. They change only what is heard, never
// the meters, and they switch themselves off for a bounce.
enum class ListenCheck : int { Off = 0, Mono, Phone };

// One line of the bounce check.
struct CheckItem
{
    enum State { Good = 0, Warn, Problem, Info };
    State state = Good;
    juce::String title, detail;
};

// Signal chain:
//   trim -> tune -> gate -> EQ -> compressor -> de-esser -> smooth -> saturation -> rider -> vocal space
//        -> doubler + harmony + shift (side by side, all hearing the clean voice) -> phone -> lo-fi -> motion -> chop
//        -> delay -> reverb -> stereo -> output -> [tracks: peak guard] [master: auto trim -> maximizer] -> metering
/** 1 = every build up to 2.0. 2 = bells and shelves that keep their shape to the top of the range; 8x oversampled saturation.
    3 = the gate no longer lifts sound that sits just under its threshold. 4 = the tube saturation is one smooth curve; the de-esser acts on esses, not on anything bright. */
static constexpr int kEngineNewest = 4;

class MUProcessor : public juce::AudioProcessor,
                    public SessionClient,
                    private juce::Timer
{
public:
    static constexpr int kLoudnessHistory = 600;   // 60 s of short-term loudness, one point per 100 ms

    MUProcessor();
    ~MUProcessor() override;

    // AudioProcessor
    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    void processBlockBypassed (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }
   #if MU_PREVIEW
    const juce::String getName() const override { return "MU 2 Preview"; }
   #else
    const juce::String getName() const override { return "Musically Unorthodox"; }
   #endif
    // MIDI reaches the plugin only where the format allows an effect to have it: VST3 and the standalone app on
    // Windows. An Audio Unit effect in Logic is never sent MIDI, so on a Mac the chords come from the grid.
   #if JUCE_WINDOWS
    bool acceptsMidi() const override { return true; }
   #else
    bool acceptsMidi() const override { return false; }
   #endif
    int getChordSlotNow() const { return chordSlotNow.load (std::memory_order_relaxed); }       // which chord of the grid is playing
    int getMidiChord() const { return midiChordNow.load (std::memory_order_relaxed); }           // the notes held on a keyboard, as twelve bits
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override
    {
        const double rv = getParam (ids::rvOn) > 0.5f ? (double) reverb.currentDecaySeconds() : 0.0;
        const double dl = getParam (ids::dlOn) > 0.5f ? (double) echo.tailSeconds() : 0.0;
        return juce::jmax (rv, dl);
    }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;
    void updateTrackProperties (const TrackProperties& properties) override;

    // SessionClient
    juce::String getDisplayName() const override;
    Role getEffectiveRole() const override;
    float getTrimDb() const override;
    void setTrimDb (float db) override;
    bool acceptsBalance() const override;
    void setAcceptsBalance (bool on) override { setParam (ids::autoBalance, on ? 1.0f : 0.0f); }
    juce::String askFromElsewhere (const juce::String& text, const juce::String& from) override;
    int getSlot() const noexcept { return slot; }
    bool fillBandsDb (std::array<float, kAnalysisBands>& out) const override;
    void applyMaskingCut (float hz, float db) override;
    float cutDbNear (float hz) const override;
    void setSessionInstanceNumber (int n) override { instanceNumber = n; }
    void resetMeasurement() override { loudness.resetIntegrated(); loudness.resetPeakHold(); mixMeter.resetIntegrated(); mixMeter.resetPeakHold(); guard.resetInputPeak(); }
    KeyEstimate getMusicKey() const override { return keyFinder.estimate(); }
    bool getNameKey (int& key, bool& minor) const override { return keyFromName (trackName, key, minor); }
    void setSongKey (int key, bool minor) override;
    bool isTuneOn() const override { return getParam (ids::tuneOn) > 0.5f; }
    float getPeakOverDb() const override;
    bool isCompressorOn() const override { return getParam (ids::compEnabled) > 0.5f; }
    juce::String tamePeaks() override;
    juce::String fitToneIfUntouched() override;
    void turnOutputDown (float db) override { setParam (ids::outputGain, juce::jlimit (-24.0f, 24.0f, getParam (ids::outputGain) - db)); }
    float getStereoCorrelation() const override { return getTotalNumOutputChannels() > 1 ? stereo.getCorrelation() : 1.0f; }

    // Access for the editor
    juce::AudioProcessorValueTreeState apvts;
    /** every change that does not come from a hand on a control goes through here: checked, previewable, undoable */
    mu::cmd::CommandCenter commands { apvts };
    SessionBus& getBus() { return *bus; }
    Updater& getUpdater() { return *updater; }
    LocalAI& getAI() { return *ai; }
    // The Learn section's own sounds (notes, an 808, drums), mixed in after everything is measured and never into a bounce.
    LessonSound& getLessonSound() { return lessonSound; }
    // MU 2.0: the practice booth lessons play through (its own tools and settings: nothing of the mix is touched),
    // and MU-01's conversation, kept here so it is still there when the window is closed and opened again
    learn::PracticeBooth& getBooth() { return booth; }
    // ---- Smart Stutter (message thread). The engine is dsp/Stutter; these are the things the page and MU-01 ask of it.
    Stutter& getStutter() { return stutter; }
    /** starts listening to a phrase. word: which sound to pick when it has been heard (0 the first, -1 the last). */
    juce::String stutterCapture (int word = 0);
    juce::String stutterStop();
    /** picks one of the sounds found in the phrase (0 the first, -1 the last) and builds the run for it */
    juce::String stutterChooseWord (int word);
    /** picks a stretch of the phrase by hand, in seconds from its start */
    juce::String stutterChoose (double startSeconds, double lengthSeconds);
    juce::String stutterSet (const StutterSettings&);
    juce::String stutterClear();
    /** what happened since the last call (a capture finished, a run was built), for the page and MU-01 to say */
    const juce::String& getStutterNote() const noexcept { return stutterNote; }
    int getStutterNoteCount() const noexcept { return stutterNotes; }
    bool isStutterWaiting() const noexcept { return stutterWaiting; }
    /** looks at a capture that has just ended, and keeps the run in step with the song's tempo. Run by the plugin's own timer. */
    void stutterTick();
    static constexpr float kFitHeardSeconds = 4.0f;      // how much of a performance a level is trusted from
    bool isFitPending() const { return fitPending; }
    void lateFitTick();                                  // called from the timer; the labs call it themselves
    /** what the late fitting of a preset did, once: empty when there is nothing new to say */
    juce::String takeFitNote() { auto n = fitNote; fitNote.clear(); return n; }
    assist::Assistant& getAssistant() { return *assistant; }
    TempoDetector& getTempoDetector() { return tempoDetector; }
    uint64_t getSamplesProcessed() const { return samplesProcessed.load (std::memory_order_relaxed); }     // stands still when the host is not running the plugin
    LocalSettings& getSettings() { return *settings; }
    juce::String tutorPrompt (const juce::String& question);   // everything the AI tutor is told before it answers
    juce::String tutorTrackNotes();                            // the measured part: this track and the session
    // The Mix Brain tab's conversation, kept here so it is still there when the window is closed and opened again.
    struct BrainExchange { juce::String question, answer; bool failed = false; };
    std::vector<BrainExchange> brainTalk;                      // message thread only
    juce::StringPairArray tutorFacts();                        // measurements turned into finished sentences for the guide notes
    const LoudnessMeter& getLoudness() const { return loudness; }                // what leaves the plugin
    const LoudnessMeter& getMixMeter() const { return mixMeter; }                // master only: the mix before the mastering stage
    const SpectrumAnalyzer& getSpectrum() const { return spectrum; }          // after the chain
    const SpectrumAnalyzer& getPreSpectrum() const { return preSpectrum; }    // before the chain
    const EQEngine& getEQ() const { return eq; }
    const Compressor& getCompressor() const { return comp; }
    const Gate& getGate() const { return gate; }
    const DeEsser& getDeEsser() const { return deEsser; }
    const Smoother& getSmoother() const { return smoother; }
    const Saturator& getSaturator() const { return saturator; }
    const Rider& getRider() const { return rider; }
    const StereoTool& getStereo() const { return stereo; }
    const Maximizer& getMaximizer() const { return maximizer; }
    const VocalSpace& getVocalSpace() const { return vocalSpace; }
    Tuner& getTuner() { return tuner; }
    const Doubler& getDoubler() const { return doubler; }
    const Reverb& getReverb() const { return reverb; }
    double getHostBpm() const { return hostBpm.load(); }
    bool hasHostTempo() const { return hostTempoKnown.load(); }
    // where the song is, in quarter notes, when the host says (MU 2.0: the robot keeps time with it)
    bool hasHostBeats() const { return hostBeatsKnown.load (std::memory_order_relaxed); }
    double getHostBeats() const { return hostBeats.load (std::memory_order_relaxed); }
    bool isStereoOut() const { return getTotalNumOutputChannels() > 1; }
    const Echo& getEcho() const { return echo; }
    const PitchFX& getPitchFX() const { return pitchFx; }
    const Phone& getPhone() const { return phone; }
    const Motion& getMotion() const { return motion; }
    const Chop& getChop() const { return chop; }
    const PeakGuard& getGuard() const { return guard; }
    juce::String findKey();            // sets the Tune key and scale: from the session if it knows the key, else from the notes sung
    SongKey songKey() const;           // what findKey would use, without changing anything
    juce::String sendKeyToSession();   // every instance in the session takes this instance's key and scale
    juce::String fitReverb();          // chooses a reverb for this track from its role, the tempo and how it sounds
    ReverbFacts reverbFacts() const;

    // Tune's graph view
    TuneGraph& getGraph() { return graph; }
    juce::CriticalSection& getGraphLock() { return graphLock; }
    void startCapture();
    void stopCapture();
    bool isCapturing() const { return graph.isCapturing(); }
    juce::String correctAllNotes (float straighten01);      // every note to the nearest note of the scale
    void resetAllNotes();
    void clearGraph();
    bool isHostPlaying() const { return hostPlaying.load (std::memory_order_relaxed); }
    double getHostSeconds() const { return hostSeconds.load (std::memory_order_relaxed); }

    // Presets for one tool, and complete sounds
    juce::String applyModulePreset (int index);
    juce::String applySound (int index);
    juce::String getModulePresetName (const juce::String& module) const;
    juce::String getSoundName() const { return apvts.state.getProperty ("soundName", juce::String()).toString(); }

    // Listening checks and the bounce check
    void setListenCheck (ListenCheck c) { listenCheck.store ((int) c); }
    ListenCheck getListenCheck() const { return (ListenCheck) listenCheck.load(); }
    std::vector<CheckItem> bounceCheck();
    RoleGuess guessRole (const RoleFeatures& f) const;
    const History<kLoudnessHistory>& getLoudnessHistory() const { return lufsHistory; }
    RoleGuess getDetectedRole() const { return detected; }
    int getSessionSlot() const { return slot; }
    int getInstanceNumber() const { return instanceNumber; }
    juce::String getTrackName() const { return trackName; }
    bool isMasterInstance() const { return getEffectiveRole() == Role::Master; }
    /** the sound engine generation this instance runs (see kEngineNewest), and moving a song to another one */
    int getEngineVersion() const noexcept { return engineVersion.load(); }
    void setEngineVersion (int v) noexcept { engineVersion.store (juce::jlimit (1, kEngineNewest, v)); }
    /** the saturator switched off but still on this instance's engine, so its delay does not change */
    SaturatorSettings saturatorOff() const noexcept { SaturatorSettings s; s.quality = engineVersion.load(); return s; }
    float getMasterAutoTrimDb() const { return masterTrimDb.load(); }
    bool isAutoLevelHeld() const { return autoLevelHeld.load(); }     // the limiter is at its sensible maximum, so the target was not chased further
    juce::String getCurrentPresetName() const { return currentPreset; }
    bool isPlaying() const { return loudness.isActive(); }

    // Analysis pump: the editor calls this every frame so the analyser moves smoothly;
    // the processor's own timer calls it when no editor is open.
    void pumpAnalysis();
    void editorOpened() { editorsOpen.fetch_add (1); }
    void editorClosed() { editorsOpen.fetch_sub (1); }

    // Listening
    void setListenMode (Listen m) { listenMode.store ((int) m); }
    Listen getListenMode() const { return (Listen) listenMode.load(); }
    void setSoloBand (int band) { soloBand = band; eq.setSoloBand (band); }
    int getSoloBand() const { return soloBand; }

    // A/B: two complete settings snapshots to flip between.
    void switchAB();
    void copyToOtherAB();
    int getABSlot() const { return abSlot; }

    // Mix Brain
    std::vector<Suggestion> analyse (juce::String& status);
    // Analyse listens first: a pass of kListenSeconds of actual sound, measured from the moment it is asked for.
    static constexpr float kListenSeconds = 8.0f;
    void startListening();
    void cancelListening();
    bool isListening() const { return spectrum.isListening(); }
    float listenedSeconds() const { return spectrum.getListenSeconds(); }
    juce::String applySuggestion (const Suggestion& s);
    // Vocal space, fitted: finds where this track covers the lead vocal (from what both have been measured doing)
    // and puts the three dips there. plan only looks; fit also sets it up and switches it on.
    VocalRoomPlan planVocalSpace() const;
    juce::String fitVocalSpace();
    EqSource getEqSource() const { return (EqSource) juce::jlimit (0, (int) EqSource::Count - 1, (int) getParam (ids::eqSource)); }
    float secondsHeard() const;

    // Reference tone (shared across the session)
    juce::String captureReference();
    juce::String matchReference (float amount01);
    bool hasReference (juce::String& sourceName) const;
    bool getReferenceBands (BandArray& out) const;

    // Actions (message thread)
    void setAutoBalanceMode (bool on);
    bool getAutoBalanceMode() const { return autoBalanceMode; }
    void balanceNow();
    void learnAndBalance (float seconds = 20.0f);
    juce::String autoCompressor();     // sets the compressor from role + measured level
    juce::String applyChainPreset (int index);
    // Fits the EQ to this voice: takes what the EQ is doing now back out of what was measured, works out what a
    // finished vocal still needs, and adds that to the EQ. Returns what it did, in words.
    juce::String fitTone();
    // Harmony's chord grid: fills it with a common progression in the key set on the Tune tab, or clears it
    static juce::StringArray chordProgressionNames (bool minor);
    juce::String fillChords (int progression);
    juce::String clearChords();
    static juce::String chordName (int mask);          // "Gm", "Bb", "F#dim"; empty for anything that is not a plain triad
    int mergeEqBand (EQBandSettings band, bool& addedToExisting);
    float eqResponseDbAt (float hz) const;          // what the fixed part of the EQ does at one frequency
    bool isEqUntouched() const;

    // ---- presets of your own. scope is "chain" for the whole plugin, or a tool's id ("tune", "reverb", ...).
    std::vector<juce::String> scopeParams (const juce::String& scope) const;        // which controls a preset of that scope holds
    juce::String scopePresetName (const juce::String& scope) const;                  // what is loaded there now (built-in or your own)
    bool presetEdited (const juce::String& scope) const;                             // a control has moved since that preset was loaded
    juce::String saveUserPreset (const juce::String& scope, const juce::String& name, bool replaceExisting, bool* ok = nullptr);
    juce::String applyUserPreset (const UserPreset& preset);
    juce::String loadUserPreset (const juce::String& scope, const juce::String& name);
    juce::String deleteUserPreset (const juce::String& scope, const juce::String& name);
    juce::String renameUserPreset (const juce::String& scope, const juce::String& name, const juce::String& newName);
    juce::String importUserPreset (const juce::File& file, bool load);
    static bool isFactoryName (const juce::String& scope, const juce::String& name);
    void applyMasterMode (int mode);

    // ---- Mastering assistant (master instance). One pass listens to the mix as it arrives; the engine then
    // decides which processors this song needs and sets them; a second pass measures the result.
    // ---- Finish: one button that brings a vocal, or a two-track beat, to what was measured on the reference records
    enum class FinishStage { Idle = 0, Listening, Checking, Done };
    juce::String startFinish();
    void cancelFinish();
    FinishStage getFinishStage() const { return (FinishStage) finishStage.load(); }
    float finishSeconds() const { return vocalProbe.read().seconds; }        // of the listening or the check in progress
    static constexpr float kFinishListenSeconds = 12.0f, kFinishCheckSeconds = 10.0f;
    juce::String getFinishText() const { return apvts.state.getProperty ("finishText", juce::String()).toString(); }
    PeakTamer& getTamer() { return tamer; }

    enum class MasterStage { Idle = 0, Listening, Settling, Checking, Done };
    static constexpr float kMasterMinSeconds = 20.0f;         // the least a decision is made from
    static constexpr float kMasterCheckSeconds = 30.0f;       // how much of the master is measured for the report
    juce::String startMastering();                             // begin listening
    juce::String finishMastering();                            // decide and apply (needs kMasterMinSeconds of sound)
    void cancelMastering();
    juce::String restyleMaster();                              // decide again from the same measurements, with the style and intensity as they are now
    juce::String undoMaster();                                 // back to how everything was before the last Analyse and master
    bool canUndoMaster() const { return ! masterUndo.empty(); }
    MasterStage getMasterStage() const { return (MasterStage) masterStage.load(); }
    float masteringSeconds() const;                            // sound heard in the pass that is running
    bool hasMixFacts() const { return mixFacts.enough(); }
    const MasterFacts& getMixFacts() const { return mixFacts; }
    juce::StringArray masterText (const juce::String& part) const;   // "detected", "processing", "left", "notes", "report": kept with the project
    // a reference: a finished song to lean towards. Either played through the master instance, or read from a file.
    juce::String startReferencePass();
    juce::String finishReferencePass();
    juce::String loadReferenceFile (const juce::File& file);
    void clearMasterReference() { refFacts = {}; refName.clear(); }
    juce::String getMasterReferenceName() const { return refFacts.enough() ? refName : juce::String(); }
    bool isReferencePass() const { return referencePass; }
    // Level-matched comparison: 0 the master as it is, 1 the master turned down to the loudness of the mix, 2 the mix itself.
    void setMasterCompare (int mode) { masterCompare.store (juce::jlimit (0, 2, mode)); }
    int getMasterCompare() const { return masterCompare.load(); }
    const MultibandComp& getMultiband() const { return multiband; }
    const Clipper& getClipper() const { return clipper; }
    void resetEQ();
    void resetTrim();
    void moveTrimAfterChain();
    float faderDb() const;             // balance trim + output gain: the gain that follows the processing
    bool isTrimBeforeChain() const { return trimBeforeChain.load(); }
    void resetMeters();
    void setParam (const juce::String& id, float value);
    float getParam (const juce::String& id) const;
    juce::String getParamText (const juce::String& id) const;
    int getCurrentTab() const { return currentTab; }
    void setCurrentTab (int t) { currentTab = t; }
    BalanceTargets currentTargets() const;

    EQBandSettings getBandSettings (int band) const;   // from the parameters (safe when audio is not running)
    void setBandSettings (int band, const EQBandSettings& s);
    int pickBandFor (const EQBandSettings& s) const;
    float eqMagnitudeDbAt (float hz) const;
    float eqBandMagnitudeDbAt (int band, float hz) const;

    static juce::Colour roleColour (Role r);

private:
    void timerCallback() override;
    void pullParameters();
    void updateLatency();
    void fitThresholds (Role presetRole, juce::String& note);
    std::vector<float> captureSnapshot() const;
    void applySnapshot (const std::vector<float>& values);

    juce::SharedResourcePointer<SessionBus> bus;
    juce::SharedResourcePointer<Updater> updater;
    juce::SharedResourcePointer<LocalAI> ai;
    juce::SharedResourcePointer<LocalSettings> settings;
    int slot = -1;
    int instanceNumber = 0;
    juce::String trackName;
    std::atomic<int> currentTab { 0 };
    bool autoBalanceMode = false;
    juce::String currentPreset;
    std::atomic<int> editorsOpen { 0 };
    std::atomic<int> listenMode { 0 };
    int soloBand = -1;

    LoudnessMeter loudness, mixMeter;
    SpectrumAnalyzer spectrum, preSpectrum;
    Gate gate;
    EQEngine eq;
    Compressor comp;
    DeEsser deEsser;
    Smoother smoother;
    Saturator saturator;
    Rider rider;
    PeakTamer tamer;                              // holds the loudest syllables (tracks only)
    LessonSound lessonSound;
    // a preset's thresholds wait for the track's level when it was loaded before enough had been heard
    bool fitPending = false;
    Role fitPendingRole = Role::Vocal;
    float fitPendingMark = 0.0f;
    juce::String fitNote;
    learn::PracticeBooth booth;
    Stutter stutter;
    bool stutterWaiting = false;        // a capture is running or has just ended and has not been looked at yet
    int stutterWord = 0;
    juce::String stutterNote;
    int stutterNotes = 0;
    std::unique_ptr<assist::Assistant> assistant;
    VocalProbe vocalProbe;                        // what Finish measures a track's output by
    VocalSpace vocalSpace;
    StereoTool stereo;
    Maximizer maximizer;
    MultibandComp multiband;
    Clipper clipper;
    MasterProbe inProbe, outProbe;
    LoudnessMeter inMeter;                 // the mix as it arrives, while a mastering pass is listening
    LoudnessMeter outMeter;                // the master, while its check pass is running (the main meter is restarted by the auto level)
    std::atomic<int> masterStage { 0 }, masterCompare { 0 };
    MasterFacts mixFacts, masterFacts, refFacts;
    MasterPlan masterPlan;
    juce::String refName;
    bool referencePass = false;
    std::vector<float> masterUndo;
    double settleStarted = 0.0;
    int settlePhase = 0;                          // 0 waiting for the new settings to arrive, 1 measuring the gain, 2 waiting after the correction
    std::array<std::vector<float>, 2> dryRing; int dryPos = 0;       // the mix as it arrived, kept for the comparison
    juce::SmoothedValue<float> compareGain { 1.0f };
    std::atomic<float> compareGainDb { 0.0f };
    MasterFacts collectFacts (const MasterProbe& probe, const LoudnessMeter& meter, const SpectrumAnalyzer& analyser) const;
    void applyMasterPlan (const MasterPlan& plan);
    void storeMasterText();
    void masterTick();
    void finishTick();
    void applyVocalFinish (const VocalFacts& heard);
    void applyBeatFinish (const VocalFacts& heard);
    void endFinish (const VocalFacts& after);
    std::atomic<int> finishStage { 0 };
    VocalFacts finishBefore;
    juce::StringArray finishDid;                  // what Finish changed, in sentences
    bool finishBeat = false, finishSetReverb = false, finishSetTamer = false, finishSetWidth = false, finishSetEss = false, finishReverbWasOff = false, finishSetDelay = false;
    bool fitDeEsserTo (float essDb);
    int finishRound = 0;
    float masterGainHeard() const;
    Tuner tuner;
    Doubler doubler;
    Reverb reverb;
    Echo echo;
    PitchFX pitchFx;
    Phone phone;
    LoFi lofi;
    Motion motion;
    Chop chop;
    PeakGuard guard;
    KeyFinder keyFinder;
    TempoDetector tempoDetector;                  // listens only while a Learn step asks for the tempo of the song
    TuneGraph graph;
    mutable juce::CriticalSection graphLock;
    juce::AudioBuffer<float> cleanBuffer;
    std::atomic<bool> hostPlaying { false };
    std::atomic<double> hostSeconds { 0.0 };
    std::atomic<int> listenCheck { 0 };
    ColourBiquad checkHp1, checkHp2, checkLp;
    int checkWas = 0, captureFrom = -1;
    bool captureSeen = false;
    std::atomic<double> hostBpm { 120.0 };
    std::atomic<bool> hostTempoKnown { false };
    std::atomic<bool> hostBeatsKnown { false };
    std::atomic<double> hostBeats { 0.0 };
    juce::AudioBuffer<float> deltaBuffer;
    juce::SmoothedValue<float> trimGain { 1.0f }, outGain { 1.0f }, masterTrimGain { 1.0f };
    std::atomic<float> masterTrimDb { 0.0f };
    std::atomic<bool> autoLevelHeld { false };
    // After Analyse and master the level is the one worked out from the whole song and stays where it is put,
    // for as long as the loudness target is the one it was worked out for.
    std::atomic<bool> masterLevelSet { false };
    std::atomic<float> masterLevelTarget { -14.0f };
    // How much louder the master is than the mix, counted only while the mix is within 10 LU of the whole song's
    // loudness: the same passages a loudness measurement of the whole song counts. (Written on the audio thread
    // while a level measurement runs, read on the message thread when it ends.)
    std::atomic<bool> gateOn { false };
    std::atomic<float> gateFloorLufs { -70.0f };
    std::atomic<double> gateIn { 0.0 }, gateOut { 0.0 }, gateSeconds { 0.0 };
    double lastAutoTrimStep = 0.0;     // seconds of processed audio
    float lastGuardState = -1000.0f;
    std::atomic<uint64_t> samplesProcessed { 0 };
    int reportedLatency = -1;
    RoleGuess detected;
    std::atomic<int> detectedRoleAtomic { (int) Role::Beat };
    History<kLoudnessHistory> lufsHistory;

    std::vector<juce::RangedAudioParameter*> abParams;
    std::array<std::vector<float>, 2> abStates;
    int abSlot = 0;

    // cached parameter pointers
    using AF = std::atomic<float>*;
    AF pRole = nullptr, pBypass = nullptr, pTrim = nullptr, pOut = nullptr, pAutoBal = nullptr;
    std::atomic<bool> trimBeforeChain { false };
    // Which generation of the sound engine this instance runs. A song saved before 2.0 has no figure and keeps
    // engine 1, so it sounds exactly as it did; a new instance starts on the newest. See docs in tools/soundlab.
    std::atomic<int> engineVersion { kEngineNewest };
    BandArray measuredThroughEq {};       // what the EQ was doing, band by band, while the long-term spectrum was being measured
    void noteEqForMeasurement();
    void restartSpectrumAverage();
    LevelProbe inputProbe;                // the level of the track as it reaches the tools
    float toolLevel() const;              // that level, or the output level without the fader if nothing has been heard at the input yet
    std::map<juce::String, std::vector<ParamValue>> loadedPreset;      // per scope: the values the loaded preset set, to tell when they have been changed
    void rememberLoaded (const juce::String& scope, const std::vector<juce::String>& ids);
    AF pTargetLufs = nullptr, pTargetTp = nullptr, pMasterAutoTrim = nullptr, pPeakGuard = nullptr, pMaxGain = nullptr;
    std::array<AF, (size_t) Role::NumRoles> pRoleOff {};
    AF pGateOn = nullptr, pGateThr = nullptr, pGateRange = nullptr, pGateAtt = nullptr, pGateRel = nullptr, pGateHold = nullptr;
    AF pEqOn = nullptr, pEqAutoGain = nullptr;
    struct BandPtrs { AF on, type, freq, gain, q, dyn, thr, range, slope, mode; };
    std::array<BandPtrs, kNumEQBands> pBands {};
    AF pCompOn = nullptr, pThr = nullptr, pRatio = nullptr, pAtt = nullptr, pRel = nullptr, pKnee = nullptr, pMakeup = nullptr, pAutoMakeup = nullptr, pMix = nullptr, pCompStyle = nullptr, pCompScHp = nullptr;
    AF pDsOn = nullptr, pDsFreq = nullptr, pDsThr = nullptr, pDsRange = nullptr, pDsMode = nullptr;
    AF pSmOn = nullptr, pSmDepth = nullptr, pSmFocus = nullptr, pSmSpeed = nullptr;
    AF pSatOn = nullptr, pSatDrive = nullptr, pSatMix = nullptr, pSatType = nullptr;
    AF pRiderOn = nullptr, pRiderTarget = nullptr, pRiderRange = nullptr, pRiderSpeed = nullptr;
    AF pTameOn = nullptr, pTameAmount = nullptr;
    AF pMbOn = nullptr, pMbCrossLow = nullptr, pMbCrossHigh = nullptr, pClipOn = nullptr, pClipAmount = nullptr, pClipSoft = nullptr;
    std::array<AF, 3> pMbBandOn {}, pMbThr {}, pMbRatio {}, pMbAtt {}, pMbRel {}, pMbGain {};
    AF pVsOn = nullptr, pVsAmount = nullptr, pVsSpeed = nullptr, pVsCentre = nullptr;
    std::array<AF, 3> pVsFreq {}, pVsCut {}, pVsQ {};
    AF pStWidth = nullptr, pStMonoBass = nullptr, pStMonoFreq = nullptr;
    AF pTuneOn = nullptr, pTuneKey = nullptr, pTuneScale = nullptr, pTuneSpeed = nullptr, pTuneAmount = nullptr, pTuneVibrato = nullptr;
    AF pDblOn = nullptr, pDblMix = nullptr, pDblDetune = nullptr, pDblTiming = nullptr, pDblWidth = nullptr, pDblVoices = nullptr;
    AF pRvOn = nullptr, pRvMix = nullptr, pRvAuto = nullptr, pRvLength = nullptr, pRvDecay = nullptr, pRvPre = nullptr, pRvTone = nullptr, pRvDuck = nullptr;
    AF pRvType = nullptr, pRvLowCut = nullptr, pRvWidth = nullptr;
    AF pTuneMode = nullptr, pTuneHold = nullptr, pTuneFormant = nullptr, pTuneNotes = nullptr, pTrackGuard = nullptr;
    AF pDlOn = nullptr, pDlMix = nullptr, pDlSync = nullptr, pDlNote = nullptr, pDlTime = nullptr, pDlFeedback = nullptr, pDlTone = nullptr, pDlWidth = nullptr, pDlDuck = nullptr;
    AF pHmOn = nullptr, pHmVoicing = nullptr, pHmMix = nullptr, pHmWidth = nullptr;
    AF pTuneFlex = nullptr, pTuneHumanise = nullptr, pTuneSlides = nullptr, pHmHumanise = nullptr;
    AF pRvSize = nullptr, pRvDiffusion = nullptr, pRvModDepth = nullptr, pRvModRate = nullptr, pRvLowDecay = nullptr, pRvEarly = nullptr, pRvFreeze = nullptr, pRvShimmer = nullptr;
    AF pDlStyle = nullptr, pDlPattern = nullptr, pDlDrive = nullptr, pDlWobble = nullptr, pDlLowCut = nullptr;
    AF pFxOrder = nullptr;
    AF pPsMode = nullptr, pPsFine = nullptr, pPsDrive = nullptr, pPsWidth = nullptr, pHmMode = nullptr, pHmLeading = nullptr, pHmChoir = nullptr, pHmChordCount = nullptr, pHmChordLength = nullptr;
    std::array<AF, 4> pHmVOn {}, pHmVSteps {}, pHmVLevel {}, pHmVPan {}, pHmVDelay {}, pHmVSize {}, pHmVDetune {};
    std::array<AF, 16> pHmChord {};
    std::array<juce::uint8, 128> midiHeld {};          // audio thread: which keys are down, where the host sends MIDI to an effect
    std::atomic<int> chordSlotNow { 0 }, midiChordNow { 0 };
    int fxOrderNow = 0;                        // audio thread: the order in force
    fxorder::Order fxOrderList = fxorder::decode (0);
    float fxOrderGain = 1.0f;                  // dips to nothing for a moment while the order changes, so it cannot click
    AF pPsOn = nullptr, pPsSemis = nullptr, pPsCharacter = nullptr, pPsMix = nullptr;
    AF pPhOn = nullptr, pPhAmount = nullptr, pPhTone = nullptr, pPhDrive = nullptr;
    AF pLfOn = nullptr, pLfCrush = nullptr, pLfWobble = nullptr, pLfMix = nullptr;
    AF pMdOn = nullptr, pMdType = nullptr, pMdRate = nullptr, pMdDepth = nullptr, pMdMix = nullptr;
    AF pChOn = nullptr, pChRate = nullptr, pChDepth = nullptr, pChShape = nullptr;
    AF pPhMode = nullptr, pPhNoise = nullptr, pLfDrive = nullptr, pLfNoise = nullptr, pLfNoiseType = nullptr, pLfWear = nullptr, pLfTone = nullptr;
    AF pMdShape = nullptr, pMdSmooth = nullptr, pMdSync = nullptr, pMdNote = nullptr, pChMode = nullptr, pChLength = nullptr, pChGate = nullptr, pChSwing = nullptr;
    std::array<AF, 16> pMdPoint {}, pChStep {};

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MUProcessor)
};
}
