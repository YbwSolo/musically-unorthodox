#include "DeEsser.h"
#include <cmath>

namespace mu
{
void DeEsser::prepare (double sampleRate, int, int numChannels)
{
    fs = sampleRate;
    channels = juce::jlimit (1, 2, numChannels);
    live.freqHz = -1.0f;   // force coefficient build
    setSettings (settings);
    reset();
}

void DeEsser::reset()
{
    for (auto& f : detFilters) f = {};
    for (auto& ch : lpFilters) for (auto& f : ch) f = {};
    for (auto& ch : hpFilters) for (auto& f : ch) f = {};
    envelope = 0.0f; gainDb = 0.0f;
    wideEnvelope = 0.0f; usualShareDb = -15.0f;
    grMeter.store (0.0f);
}

void DeEsser::setSettings (const DeEsserSettings& s) noexcept
{
    settings = s;
    if (std::abs (live.freqHz - s.freqHz) > 1.0f)
    {
        // Detector: bell-shaped band-pass built from a peak filter with +24 dB then normalised,
        // simpler: use a 2nd-order band-pass (RBJ constant 0 dB peak gain).
        const double f = juce::jlimit (1000.0, fs * 0.45, (double) s.freqHz);
        const double w0 = 2.0 * juce::MathConstants<double>::pi * f / fs;
        const double q = 1.4;
        const double alpha = std::sin (w0) / (2.0 * q);
        const double cw = std::cos (w0);
        const double a0 = 1.0 + alpha;
        detCoeffs = { (float) (alpha / a0), 0.0f, (float) (-alpha / a0), (float) (-2.0 * cw / a0), (float) ((1.0 - alpha) / a0) };
        // LR4 crossover a little below the ess frequency so the whole sibilant region is in the high band.
        lpCoeffs = EQEngine::computeCoefficients ({ true, EQType::HighCut, (float) (f * 0.6), 0.0f, 0.7071f }, fs);
        hpCoeffs = EQEngine::computeCoefficients ({ true, EQType::LowCut, (float) (f * 0.6), 0.0f, 0.7071f }, fs);
        live.freqHz = s.freqHz;
    }
}

void DeEsser::process (juce::AudioBuffer<float>& buffer) noexcept
{
    const int n = buffer.getNumSamples();
    const int ch = juce::jmin (channels, buffer.getNumChannels());
    if (n == 0 || ch == 0) return;
    if (! settings.enabled)
    {
        // off: nothing is changed, but the esses are still listened for
        float top = loudest.load (std::memory_order_relaxed);
        for (int i = 0; i < n; ++i)
        {
            float det = 0.0f;
            for (int c = 0; c < ch; ++c) det = juce::jmax (det, std::abs (detFilters[(size_t) c].run (buffer.getSample (c, i), detCoeffs)));
            top = juce::jmax (top, det);
        }
        loudest.store (top, std::memory_order_relaxed);
        gainDb = 0.0f; grMeter.store (0.0f, std::memory_order_relaxed); return;
    }

    const float att = std::exp (-1.0f / (float) (fs * 0.0005));
    const float rel = std::exp (-1.0f / (float) (fs * 0.040));
    const float gAtt = std::exp (-1.0f / (float) (fs * 0.0008));
    const float gRel = std::exp (-1.0f / (float) (fs * 0.060));
    float minGain = 0.0f;
    float top = loudest.load (std::memory_order_relaxed);
    const bool byShare = settings.design >= 2;
    // what is usual for this voice is learnt quickly downwards and slowly upwards, so it settles on the sung
    // parts and a run of esses does not drag it up
    const float shareDown = 1.0f - std::exp (-1.0f / (float) (fs * 0.4)), shareUp = 1.0f - std::exp (-1.0f / (float) (fs * 3.0));

    for (int i = 0; i < n; ++i)
    {
        float det = 0.0f, wide = 0.0f;
        for (int c = 0; c < ch; ++c)
        {
            const float x = buffer.getSample (c, i);
            det = juce::jmax (det, std::abs (detFilters[(size_t) c].run (x, detCoeffs)));
            wide = juce::jmax (wide, std::abs (x));
        }
        envelope = det > envelope ? att * envelope + (1.0f - att) * det : rel * envelope + (1.0f - rel) * det;
        if (det > top) top = det;
        const float lvl = juce::Decibels::gainToDecibels (envelope, -120.0f);
        const float over = lvl - settings.thresholdDb;
        float target = over > 0.0f ? -juce::jmin (settings.rangeDb, over * 1.5f) : 0.0f;
        if (byShare)
        {
            wideEnvelope = wide > wideEnvelope ? att * wideEnvelope + (1.0f - att) * wide : rel * wideEnvelope + (1.0f - rel) * wide;
            const float wideLvl = juce::Decibels::gainToDecibels (wideEnvelope, -120.0f);
            const float shareDb = lvl - wideLvl;                 // how much of the sound is around the ess frequency
            if (wideLvl > -60.0f) usualShareDb += (shareDb - usualShareDb) * (shareDb < usualShareDb ? shareDown : shareUp);
            // An ess by this voice's own standard: nothing at 6 dB above its usual share, everything at 11 dB above.
            // Or an ess by any standard: a sound that is nearly all top end (within 4 dB of the whole signal) is
            // treated as one whatever is usual, so a track that is bright all the time (cymbals) is still controlled.
            target *= juce::jmax (juce::jlimit (0.0f, 1.0f, (shareDb - usualShareDb - 6.0f) / 5.0f), juce::jlimit (0.0f, 1.0f, (shareDb + 8.0f) / 4.0f));
        }
        gainDb = target < gainDb ? gAtt * gainDb + (1.0f - gAtt) * target : gRel * gainDb + (1.0f - gRel) * target;
        minGain = juce::jmin (minGain, gainDb);
        const float g = juce::Decibels::decibelsToGain (gainDb);

        for (int c = 0; c < ch; ++c)
        {
            float* d = buffer.getWritePointer (c) + i;
            if (settings.splitBand)
            {
                auto& lp = lpFilters[(size_t) c];
                auto& hp = hpFilters[(size_t) c];
                const float low = lp[1].run (lp[0].run (*d, lpCoeffs), lpCoeffs);
                const float high = hp[1].run (hp[0].run (*d, hpCoeffs), hpCoeffs);
                *d = low + high * g;
            }
            else *d *= g;
        }
    }
    grMeter.store (minGain, std::memory_order_relaxed);
    loudest.store (top, std::memory_order_relaxed);
}
}
