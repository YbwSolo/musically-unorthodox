#pragma once
#include <juce_dsp/juce_dsp.h>
#include <cmath>
#include <vector>
#include <array>

namespace mu
{
struct SaturatorSettings
{
    bool enabled = false;
    float driveDb = 6.0f;
    float mix = 0.4f;    // 0..1
    int type = 0;        // 0 tape, 1 tube, 2 warm
    // 1 = as every build up to 2.0 sounded (2x oversampling). 2 = the 2.0 engine: 8x oversampling, so driving it hard
    // no longer folds false tones back into the audible range, and drive changes glide instead of stepping.
    // 4 = the tube's own curve is replaced (see kSmoothTube).
    int quality = 1;
};

// Harmonic saturation, 2x oversampled, level-compensated so turning it on does not just get louder.
class Saturator
{
public:
    void prepare (double sampleRate, int maxBlockSize, int numChannels);
    void reset();
    void setSettings (const SaturatorSettings& s) noexcept { settings = s; }
    void process (juce::AudioBuffer<float>& buffer) noexcept;

    // The tube as it was up to engine 3 made its even harmonics by turning the negative half of the wave down to
    // 85 %. That is a corner at zero, and a corner at zero distorts a quiet sound exactly as much as a loud one:
    // 3.4 % on a tone at -40 dBFS, where a valve would be clean, and with harmonics that fall away slowly (the
    // fifth only 15 dB under the second). From engine 4 the tube is one smooth curve, a tanh worked off-centre:
    // the same amount of colour as before on loud sounds (within a decibel at -6 and -12 dBFS), mostly second
    // harmonic, and fading to nothing as the sound gets quieter. The price of an even curve is a little more
    // difference tone under two close high notes (measured in tools/soundlab/results/sat-compare-build21.json).
    // curve() and levelMatch() take this as type kSmoothTube.
    static constexpr int kSmoothTube = 3;
    static float shape (float x, int type, float drive) noexcept;
    /** the curve alone, without level compensation, and the compensation for a drive (2.0 engine) */
    static float curve (float in, int type) noexcept;
    static float levelMatch (int type, float drive) noexcept;
    int getLatencySamples() const noexcept { return latency; }
    /** what the latency will be with these settings, before the next block is processed */
    int latencyFor (int quality) const noexcept { return quality >= 2 ? latencyHq : latencyLegacy; }

private:
    double fs = 48000.0;
    int channels = 2;
    SaturatorSettings settings;
    std::unique_ptr<juce::dsp::Oversampling<float>> os, osHq;
    int latencyLegacy = 1, latencyHq = 1, liveQuality = 1;
    float lastDrive = 1.0f;
    juce::AudioBuffer<float> dry;
    std::array<std::vector<float>, 2> dryDelay;   // dry path = pure delay matching the oversampler's latency
    int dryPos = 0, latency = 0;
    bool wetWasActive = false;
    juce::SmoothedValue<float> driveSmooth { 1.0f }, mixSmooth { 0.0f };
    std::array<float, 2> dcState {}, dcPrev {};
};
}
