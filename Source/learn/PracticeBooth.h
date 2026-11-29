#pragma once
#include <juce_audio_basics/juce_audio_basics.h>
#include <atomic>
#include <memory>
#include "../dsp/Compressor.h"
#include "../dsp/Reverb.h"
#include "../dsp/EQEngine.h"

// The Learn section's practice booth.
//
// A lesson needs something to hear a technique on, and it must be impossible for a lesson to change the
// student's mix. The booth is a second, separate signal path: a few seconds of sound (an example made here, or
// the student's own track captured as it arrives), looped through the booth's own compressor, EQ band or
// reverb, with the booth's own settings. None of the plugin's parameters are read or written. While the booth
// is playing, its sound replaces the plugin's output; it is never rendered into a bounce.
//
// The same tools, with the same settings, can be run over the whole loop at once on the message thread. That
// is where a lesson's pictures come from: the waveform after the compressor is the compressor's own output,
// not a drawing of what a compressor is supposed to do.
//
// Nothing is allocated until a lesson first asks for the booth, so an instance that never opens Learn pays
// nothing for it.
namespace mu::learn
{
struct BoothSettings
{
    int tool = 0;                 // 0 none (the loop as it is), 1 compressor, 2 EQ, 3 reverb
    bool bypass = false;          // hear the loop without the tool, at the same moment in the loop
    // compressor
    float threshold = -18.0f, ratio = 4.0f, attackMs = 10.0f, releaseMs = 120.0f, makeupDb = 0.0f;
    // one EQ band
    int eqType = (int) EQType::Bell;
    float eqFreq = 1000.0f, eqGain = 0.0f, eqQ = 1.0f;
    bool eqSolo = false;          // hear only what the band covers
    // reverb
    int rvType = 0;
    float rvDecay = 1.2f, rvMix = 0.3f, rvPreMs = 20.0f, rvSize = 1.0f;
};

class PracticeBooth
{
public:
    enum class Mode : int { Off = 0, Capturing, Playing, Loading };
    static constexpr double kSeconds = 6.0;
    static constexpr int kPoints = 480;              // how finely a loop is drawn

    void prepare (double sampleRate, int maxBlock);

    // ---- audio thread
    void capture (const juce::AudioBuffer<float>& input) noexcept;      // start of the block: the track as it arrives
    void render (juce::AudioBuffer<float>& output) noexcept;            // end of the block: replaces the output while playing

    // ---- message thread
    bool arm();                                       // allocate (once); false if the sample rate is not known yet
    bool isArmed() const noexcept { return armed.load(); }
    /** an example made here: "drums", "voice", "noise" (with a ring at ringHz, for finding by ear), "clap" */
    bool loadExample (const juce::String& name, float ringHz = 0.0f);
    void startCapture();                              // record the track as it arrives; stops by itself when full
    float captureProgress() const noexcept;           // 0..1
    bool captureDone() const noexcept { return mode.load() == (int) Mode::Off && captured.load(); }
    float loopPeakDb() const;                         // how loud what is in the loop is (to tell silence from sound)
    void play (bool shouldPlay);
    bool isPlaying() const noexcept { return mode.load() == (int) Mode::Playing; }
    void setSettings (const BoothSettings&);
    BoothSettings getSettings() const { return shown; }
    float playhead() const noexcept;                  // 0..1 through the loop
    float reductionDb() const noexcept { return boothGr.load (std::memory_order_relaxed); }
    juce::String source() const { return sourceName; }
    void release();                                   // the lesson is closed: silence, and give the memory back

    /** The whole loop through the tool as it is set, all at once. */
    struct Picture
    {
        std::vector<float> before, after;             // peak level of each slice of the loop, 0..1
        std::vector<float> reductionDb;               // compressor: how much it was turning down in each slice (positive dB)
        std::vector<float> curveDb;                   // EQ: the band's response at kCurvePoints frequencies, 20 Hz to 20 kHz
        std::vector<float> spectrumDb;                // EQ: the loop's long-term spectrum on the same frequencies, after the band
        std::vector<float> decayDb;                   // reverb: level of the tail of one clap against time (kPoints over tailSeconds)
        float tailSeconds = 0.0f, rt60 = 0.0f;        // reverb: how long the picture covers, and the measured time to fall 60 dB
        float maxReductionDb = 0.0f, averageReductionDb = 0.0f, peakBeforeDb = -120.0f, peakAfterDb = -120.0f;
        float loudBeforeDb = -120.0f, loudAfterDb = -120.0f;   // RMS of the whole loop
        float crestBeforeDb = 0.0f, crestAfterDb = 0.0f;       // peak over RMS: what compression reduces
        float spreadBeforeDb = 0.0f, spreadAfterDb = 0.0f;     // how far the loudest moments stand above the ordinary ones (98th against 50th percentile of the slices that have sound in them)
    };
    static constexpr int kCurvePoints = 96;
    Picture picture() const;

    int loopSamples() const noexcept { return length.load(); }
    double sampleRate() const noexcept { return fs; }

private:
    void apply (juce::AudioBuffer<float>& block, const BoothSettings& s, Compressor& c, Reverb& r, std::array<std::array<Biquad, 2>, EQEngine::kMaxStages>& filters,
                std::array<BiquadCoeffs, EQEngine::kMaxStages>& coeffs, int& stages, BoothSettings& last) const noexcept;
    static void designBand (const BoothSettings& s, double fs, std::array<BiquadCoeffs, EQEngine::kMaxStages>& coeffs, int& stages) noexcept;
    bool waitForAudio (Mode m);
    void fillExample (const juce::String& name, float ringHz);

    double fs = 0.0;
    int maxBlock = 512;
    std::atomic<bool> armed { false }, captured { false };
    std::atomic<int> mode { 0 }, seenMode { -1 }, length { 0 }, writePos { 0 }, readPos { 0 };
    std::atomic<unsigned int> blocks { 0 };
    juce::AudioBuffer<float> loop;                    // two channels, kSeconds long
    juce::AudioBuffer<float> work;

    // the tool as the audio thread runs it
    Compressor comp;
    Reverb reverb;
    std::array<std::array<Biquad, 2>, EQEngine::kMaxStages> eqFilters;
    std::array<BiquadCoeffs, EQEngine::kMaxStages> eqCoeffs {};
    int eqStages = 0;
    BoothSettings liveLast;
    std::atomic<float> boothGr { 0.0f };

    // settings cross to the audio thread as plain numbers
    struct Shared
    {
        std::atomic<int> tool { 0 }, eqType { 2 }, rvType { 0 };
        std::atomic<bool> bypass { false }, eqSolo { false };
        std::atomic<float> threshold { -18.0f }, ratio { 4.0f }, attackMs { 10.0f }, releaseMs { 120.0f }, makeupDb { 0.0f },
                           eqFreq { 1000.0f }, eqGain { 0.0f }, eqQ { 1.0f }, rvDecay { 1.2f }, rvMix { 0.3f }, rvPreMs { 20.0f }, rvSize { 1.0f };
    } shared;
    BoothSettings read() const noexcept;
    BoothSettings shown;
    juce::String sourceName;
    juce::SmoothedValue<float> fade { 0.0f };
};
}
