#pragma once
#include "EQEngine.h"
#include <atomic>

namespace mu
{
struct DeEsserSettings
{
    bool enabled = false;
    float freqHz = 6000.0f;
    float thresholdDb = -30.0f;
    float rangeDb = 6.0f;
    bool splitBand = true;   // true: only the highs are pulled; false: whole signal ducks
    // 1 = as every build up to engine 3: anything loud enough around the ess frequency is turned down.
    // 2 = engine 4: it also has to be an ess. See the note on the class.
    int design = 1;
};

// Sibilance controller. Detector is a band-pass around the ess frequency; in split mode the signal goes
// through a Linkwitz-Riley crossover (sums flat) so only the top end is attenuated.
//
// Up to engine 3 the only question asked was "is it loud around the ess frequency?". On a real vocal the
// answer is yes for a bright vowel nearly as often as for an ess (measured on a raw rap vocal: the esses' band
// level had a median of -33 dB, the vowels' -37, with wide overlap), so a de-esser set to take 6 dB off the
// esses also took 4 dB of top end off the sung words. What does tell them apart is how much of the sound is top
// end: on the same vocal the band sat 4 dB under the whole signal on esses and 15 dB under it on vowels.
// From engine 4 the de-esser measures that share, learns what is normal for this voice as it plays (so an EQ
// in front of it does not fool it), and acts only when the share stands well above normal. The threshold and
// range mean what they did.
class DeEsser
{
public:
    void prepare (double sampleRate, int maxBlockSize, int numChannels);
    void reset();
    void setSettings (const DeEsserSettings& s) noexcept;
    void process (juce::AudioBuffer<float>& buffer) noexcept;
    float getGainReductionDb() const noexcept { return grMeter.load (std::memory_order_relaxed); }
    // the loudest ess that has arrived since the last reset, in the units of the threshold (measured whether the
    // de-esser is on or off, so the threshold can be set from it)
    float getLoudestEssDb() const noexcept { return juce::Decibels::gainToDecibels (loudest.load (std::memory_order_relaxed), -120.0f); }
    void resetLoudestEss() noexcept { loudest.store (0.0f, std::memory_order_relaxed); }

private:
    struct Biquad { float z1 = 0.0f, z2 = 0.0f; inline float run (float x, const BiquadCoeffs& c) noexcept { const float y = c[0]*x + z1; z1 = c[1]*x - c[3]*y + z2; z2 = c[2]*x - c[4]*y; return y; } };

    double fs = 48000.0;
    int channels = 2;
    DeEsserSettings settings, live;
    BiquadCoeffs detCoeffs {}, lpCoeffs {}, hpCoeffs {};
    std::array<Biquad, 2> detFilters;
    std::array<std::array<Biquad, 2>, 2> lpFilters, hpFilters;   // Linkwitz-Riley 4th order: two cascaded Butterworth stages per side
    float envelope = 0.0f, gainDb = 0.0f;
    float wideEnvelope = 0.0f, usualShareDb = -15.0f;      // engine 4: the whole signal's level, and the band's usual share of it for this voice
    std::atomic<float> grMeter { 0.0f };
    std::atomic<float> loudest { 0.0f };
};
}
