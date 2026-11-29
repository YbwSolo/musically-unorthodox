#include "PracticeBooth.h"
#include <juce_dsp/juce_dsp.h>

namespace mu::learn
{
namespace
{
BiquadCoeffs bandPass (float hz, float q, double fs) noexcept
{
    const double w = juce::MathConstants<double>::twoPi * juce::jlimit (20.0, fs * 0.45, (double) hz) / fs;
    const double alpha = std::sin (w) / (2.0 * juce::jmax (0.3, (double) q)), a0 = 1.0 + alpha;
    return { (float) (alpha / a0), 0.0f, (float) (-alpha / a0), (float) (-2.0 * std::cos (w) / a0), (float) ((1.0 - alpha) / a0) };
}

CompressorSettings compSettings (const BoothSettings& s)
{
    CompressorSettings c;
    c.enabled = true; c.thresholdDb = s.threshold; c.ratio = s.ratio; c.attackMs = s.attackMs; c.releaseMs = s.releaseMs;
    c.kneeDb = 6.0f; c.makeupDb = s.makeupDb; c.autoMakeup = false; c.mix = 1.0f; c.style = CompStyle::Clean; c.sidechainHpHz = 20.0f;
    return c;
}

ReverbSettings reverbSettings (const BoothSettings& s)
{
    ReverbSettings r;
    r.enabled = true; r.mix = s.rvMix; r.autoTime = false; r.decaySeconds = s.rvDecay; r.preDelayMs = s.rvPreMs; r.tone = 0.5f; r.duck = 0.0f;
    r.type = juce::jlimit (0, Reverb::typeNames().size() - 1, s.rvType); r.lowCutHz = 150.0f; r.width = 1.0f; r.size = s.rvSize;
    return r;
}

bool sameBand (const BoothSettings& a, const BoothSettings& b) noexcept
{
    return a.eqType == b.eqType && a.eqFreq == b.eqFreq && a.eqGain == b.eqGain && a.eqQ == b.eqQ && a.eqSolo == b.eqSolo;
}
}

void PracticeBooth::prepare (double sampleRate, int block)
{
    // called with the audio stopped. A loop recorded at another sample rate would play at the wrong speed: let it go.
    if (armed.load() && std::abs (sampleRate - fs) > 0.5) release();
    fs = sampleRate; maxBlock = juce::jmax (16, block);
    if (armed.load()) { work.setSize (2, maxBlock, false, false, true); comp.prepare (fs, maxBlock, 2); reverb.prepare (fs, maxBlock, 2); }
    fade.reset (fs, 0.03);
}

bool PracticeBooth::arm()
{
    if (armed.load()) return true;
    if (fs <= 0.0) return false;
    loop.setSize (2, (int) std::ceil (fs * kSeconds));
    loop.clear();
    work.setSize (2, maxBlock);
    comp.prepare (fs, maxBlock, 2);
    reverb.prepare (fs, maxBlock, 2);
    fade.reset (fs, 0.03);
    length.store (0); readPos.store (0); writePos.store (0);
    armed.store (true);
    return true;
}

void PracticeBooth::release()
{
    if (! armed.load()) return;
    waitForAudio (Mode::Loading);
    armed.store (false);
    // the audio thread has seen Loading and will not touch the buffers again until armed
    juce::Thread::sleep (2);
    loop.setSize (0, 0); work.setSize (0, 0);
    length.store (0); captured.store (false);
    mode.store ((int) Mode::Off);
    sourceName.clear();
}

bool PracticeBooth::waitForAudio (Mode m)
{
    mode.store ((int) m);
    const auto start = juce::Time::getMillisecondCounter();
    const auto seenBlocks = blocks.load();
    while (seenMode.load() != (int) m)
    {
        const auto waited = juce::Time::getMillisecondCounter() - start;
        if (waited > 80 && blocks.load() == seenBlocks) return false;      // no audio is running: nothing can be in the way
        if (waited > 400) return false;
        juce::Thread::sleep (1);
    }
    return true;
}

BoothSettings PracticeBooth::read() const noexcept
{
    BoothSettings s;
    s.tool = shared.tool.load (std::memory_order_relaxed); s.bypass = shared.bypass.load (std::memory_order_relaxed);
    s.threshold = shared.threshold.load (std::memory_order_relaxed); s.ratio = shared.ratio.load (std::memory_order_relaxed);
    s.attackMs = shared.attackMs.load (std::memory_order_relaxed); s.releaseMs = shared.releaseMs.load (std::memory_order_relaxed); s.makeupDb = shared.makeupDb.load (std::memory_order_relaxed);
    s.eqType = shared.eqType.load (std::memory_order_relaxed); s.eqFreq = shared.eqFreq.load (std::memory_order_relaxed); s.eqGain = shared.eqGain.load (std::memory_order_relaxed);
    s.eqQ = shared.eqQ.load (std::memory_order_relaxed); s.eqSolo = shared.eqSolo.load (std::memory_order_relaxed);
    s.rvType = shared.rvType.load (std::memory_order_relaxed); s.rvDecay = shared.rvDecay.load (std::memory_order_relaxed); s.rvMix = shared.rvMix.load (std::memory_order_relaxed);
    s.rvPreMs = shared.rvPreMs.load (std::memory_order_relaxed); s.rvSize = shared.rvSize.load (std::memory_order_relaxed);
    return s;
}

void PracticeBooth::setSettings (const BoothSettings& in)
{
    auto s = in;
    s.tool = juce::jlimit (0, 3, s.tool);
    s.threshold = juce::jlimit (-60.0f, 0.0f, s.threshold); s.ratio = juce::jlimit (1.0f, 20.0f, s.ratio);
    s.attackMs = juce::jlimit (0.1f, 200.0f, s.attackMs); s.releaseMs = juce::jlimit (10.0f, 1500.0f, s.releaseMs); s.makeupDb = juce::jlimit (-12.0f, 24.0f, s.makeupDb);
    s.eqType = juce::jlimit (0, (int) EQType::Notch, s.eqType); s.eqFreq = juce::jlimit (20.0f, 20000.0f, s.eqFreq); s.eqGain = juce::jlimit (-18.0f, 18.0f, s.eqGain); s.eqQ = juce::jlimit (0.3f, 12.0f, s.eqQ);
    s.rvType = juce::jlimit (0, Reverb::typeNames().size() - 1, s.rvType); s.rvDecay = juce::jlimit (0.2f, 8.0f, s.rvDecay); s.rvMix = juce::jlimit (0.0f, 1.0f, s.rvMix);
    s.rvPreMs = juce::jlimit (0.0f, 200.0f, s.rvPreMs); s.rvSize = juce::jlimit (0.3f, 2.0f, s.rvSize);
    shown = s;
    shared.tool.store (s.tool); shared.bypass.store (s.bypass);
    shared.threshold.store (s.threshold); shared.ratio.store (s.ratio); shared.attackMs.store (s.attackMs); shared.releaseMs.store (s.releaseMs); shared.makeupDb.store (s.makeupDb);
    shared.eqType.store (s.eqType); shared.eqFreq.store (s.eqFreq); shared.eqGain.store (s.eqGain); shared.eqQ.store (s.eqQ); shared.eqSolo.store (s.eqSolo);
    shared.rvType.store (s.rvType); shared.rvDecay.store (s.rvDecay); shared.rvMix.store (s.rvMix); shared.rvPreMs.store (s.rvPreMs); shared.rvSize.store (s.rvSize);
}

void PracticeBooth::designBand (const BoothSettings& s, double fs, std::array<BiquadCoeffs, EQEngine::kMaxStages>& coeffs, int& stages) noexcept
{
    if (s.eqSolo) { coeffs[0] = bandPass (s.eqFreq, juce::jmax (1.0f, s.eqQ), fs); coeffs[1] = coeffs[0]; stages = 2; return; }
    EQBandSettings b;
    b.enabled = true; b.type = (EQType) s.eqType; b.freqHz = s.eqFreq; b.gainDb = s.eqGain; b.q = s.eqQ; b.slope = 1; b.design = 2;
    stages = EQEngine::computeStages (b, fs, coeffs);
}

void PracticeBooth::apply (juce::AudioBuffer<float>& block, const BoothSettings& s, Compressor& c, Reverb& r, std::array<std::array<Biquad, 2>, EQEngine::kMaxStages>& filters,
                           std::array<BiquadCoeffs, EQEngine::kMaxStages>& coeffs, int& stages, BoothSettings& last) const noexcept
{
    if (s.bypass || s.tool == 0) return;
    if (s.tool == 1) { c.setSettings (compSettings (s)); c.process (block); }
    else if (s.tool == 2)
    {
        if (stages == 0 || ! sameBand (s, last)) designBand (s, fs, coeffs, stages);
        for (int ch = 0; ch < block.getNumChannels() && ch < 2; ++ch)
        {
            auto* d = block.getWritePointer (ch);
            for (int k = 0; k < stages; ++k)
                for (int i = 0; i < block.getNumSamples(); ++i) d[i] = filters[(size_t) k][(size_t) ch].process (d[i], coeffs[(size_t) k]);
        }
    }
    else if (s.tool == 3) { r.setSettings (reverbSettings (s)); r.process (block); }
    last = s;
}

void PracticeBooth::capture (const juce::AudioBuffer<float>& input) noexcept
{
    const int m = mode.load (std::memory_order_acquire);
    seenMode.store (m, std::memory_order_release);
    blocks.store (blocks.load (std::memory_order_relaxed) + 1, std::memory_order_relaxed);
    if (m != (int) Mode::Capturing || ! armed.load (std::memory_order_acquire)) return;
    const int size = loop.getNumSamples();
    int w = writePos.load (std::memory_order_relaxed);
    const int n = juce::jmin (input.getNumSamples(), size - w);
    for (int ch = 0; ch < 2; ++ch)
        if (n > 0) loop.copyFrom (ch, w, input, juce::jmin (ch, input.getNumChannels() - 1), 0, n);
    w += n;
    writePos.store (w, std::memory_order_relaxed);
    if (w >= size)
    {
        length.store (size, std::memory_order_release);
        captured.store (true, std::memory_order_release);
        mode.store ((int) Mode::Off, std::memory_order_release);
    }
}

void PracticeBooth::render (juce::AudioBuffer<float>& output) noexcept
{
    const int m = mode.load (std::memory_order_acquire);
    seenMode.store (m, std::memory_order_release);
    if (m == (int) Mode::Loading || m == (int) Mode::Capturing || ! armed.load (std::memory_order_acquire)) { fade.setCurrentAndTargetValue (0.0f); return; }
    const int len = length.load (std::memory_order_acquire);
    fade.setTargetValue (m == (int) Mode::Playing && len > 0 ? 1.0f : 0.0f);
    if (len <= 0 || (! fade.isSmoothing() && fade.getTargetValue() <= 0.0f)) return;

    const int n = juce::jmin (output.getNumSamples(), work.getNumSamples());
    int pos = readPos.load (std::memory_order_relaxed);
    if (pos >= len) pos = 0;
    for (int i = 0; i < n; ++i)
    {
        work.setSample (0, i, loop.getSample (0, pos));
        work.setSample (1, i, loop.getSample (1, pos));
        if (++pos >= len) pos = 0;
    }
    readPos.store (pos, std::memory_order_relaxed);
    juce::AudioBuffer<float> block (work.getArrayOfWritePointers(), 2, n);
    const auto s = read();
    apply (block, s, comp, reverb, eqFilters, eqCoeffs, eqStages, liveLast);
    boothGr.store (s.tool == 1 && ! s.bypass ? std::abs (comp.getGainReductionDb()) : 0.0f, std::memory_order_relaxed);

    for (int i = 0; i < n; ++i)
    {
        const float f = fade.getNextValue();
        for (int ch = 0; ch < output.getNumChannels(); ++ch)
        {
            const float booth = juce::jlimit (-1.0f, 1.0f, work.getSample (juce::jmin (ch, 1), i));       // a lesson can never send anything over full scale
            output.setSample (ch, i, output.getSample (ch, i) * (1.0f - f) + booth * f);
        }
    }
}

void PracticeBooth::startCapture()
{
    if (! arm()) return;
    waitForAudio (Mode::Loading);
    writePos.store (0); readPos.store (0); length.store (0); captured.store (false);
    sourceName = "yours";
    mode.store ((int) Mode::Capturing);
}

float PracticeBooth::captureProgress() const noexcept
{
    const int size = loop.getNumSamples();
    return size > 0 ? juce::jlimit (0.0f, 1.0f, (float) writePos.load() / (float) size) : 0.0f;
}

void PracticeBooth::play (bool shouldPlay)
{
    if (! armed.load() || mode.load() == (int) Mode::Capturing) return;
    mode.store ((int) (shouldPlay && length.load() > 0 ? Mode::Playing : Mode::Off));
}

float PracticeBooth::playhead() const noexcept
{
    const int len = length.load();
    return len > 0 ? (float) readPos.load() / (float) len : 0.0f;
}

float PracticeBooth::loopPeakDb() const
{
    const int len = length.load();
    if (len <= 0 || loop.getNumSamples() < len) return -120.0f;
    return juce::Decibels::gainToDecibels (loop.getMagnitude (0, len), -120.0f);
}

bool PracticeBooth::loadExample (const juce::String& name, float ringHz)
{
    if (! arm()) return false;
    const bool wasPlaying = isPlaying();
    waitForAudio (Mode::Loading);
    fillExample (name, ringHz);
    readPos.store (0); captured.store (false);
    sourceName = name;
    comp.reset(); reverb.reset();
    mode.store ((int) (wasPlaying ? Mode::Playing : Mode::Off));
    return true;
}

// ---- the examples: made here from nothing, so a lesson always has something to play
void PracticeBooth::fillExample (const juce::String& name, float ringHz)
{
    loop.clear();
    const int size = loop.getNumSamples();
    auto* L = loop.getWritePointer (0);
    juce::Random rnd (name.hashCode());
    auto noise = [&rnd] { return rnd.nextFloat() * 2.0f - 1.0f; };
    const double pi2 = juce::MathConstants<double>::twoPi;
    int len = size;

    if (name == "drums")
    {
        const double beat = 60.0 / 100.0;                       // 100 bpm, two bars
        len = juce::jmin (size, (int) (beat * 8.0 * fs));
        auto kick = [&] (double at, float level)
        {
            const int start = (int) (at * fs);
            double phase = 0.0;
            for (int i = 0; i < (int) (0.32 * fs) && start + i < len; ++i)
            {
                const double t = (double) i / fs;
                phase += pi2 * (45.0 + 110.0 * std::exp (-t * 38.0)) / fs;
                L[start + i] += level * (float) (std::sin (phase) * std::exp (-t * 9.0)) + level * 0.25f * noise() * (float) std::exp (-t * 400.0);
            }
        };
        auto snare = [&] (double at, float level)
        {
            const int start = (int) (at * fs);
            float lp = 0.0f;
            for (int i = 0; i < (int) (0.24 * fs) && start + i < len; ++i)
            {
                const double t = (double) i / fs;
                const float n = noise(); lp += 0.35f * (n - lp);
                L[start + i] += level * ((n - lp) * (float) std::exp (-t * 22.0) * 0.8f + (float) (std::sin (pi2 * 190.0 * t) * std::exp (-t * 30.0)) * 0.6f);
            }
        };
        auto hat = [&] (double at, float level)
        {
            const int start = (int) (at * fs);
            float prev = 0.0f;
            for (int i = 0; i < (int) (0.05 * fs) && start + i < len; ++i)
            {
                const float n = noise(); const float hp = n - prev; prev = n;
                L[start + i] += level * hp * (float) std::exp (-(double) i / fs * 90.0);
            }
        };
        for (int bar = 0; bar < 2; ++bar)
        {
            const double b0 = bar * 4.0 * beat;
            kick (b0, 0.55f); kick (b0 + 2.0 * beat, 0.5f); if (bar == 1) kick (b0 + 2.5 * beat, 0.42f);
            snare (b0 + beat, 0.42f);
            snare (b0 + 3.0 * beat, bar == 1 ? 0.95f : 0.4f);     // one hit far louder than the rest: what a compressor is for
            snare (b0 + 3.75 * beat, 0.12f);                      // a ghost note, nearly lost
            for (int e = 0; e < 8; ++e) hat (b0 + e * 0.5 * beat, e % 2 == 0 ? 0.12f : 0.07f);
        }
        loop.applyGain (0, 0, len, 0.6f);                           // room above the loudest hit, so make-up gain has somewhere to go
    }
    else if (name == "voice")
    {
        // a sung phrase made from a buzz through three resonances per vowel, some words loud and some nearly lost
        len = juce::jmin (size, (int) (4.8 * fs));
        struct Syllable { double at, dur, hz; float level; float f1, f2, f3; };
        const Syllable phrase[] = { { 0.10, 0.50, 146.8, 0.30f, 700, 1200, 2600 }, { 0.70, 0.55, 164.8, 0.95f, 300, 2300, 3000 }, { 1.40, 0.45, 146.8, 0.45f, 450, 800, 2600 },
                                    { 2.00, 0.80, 196.0, 1.00f, 700, 1200, 2600 }, { 3.00, 0.45, 174.6, 0.22f, 300, 2300, 3000 }, { 3.60, 0.90, 146.8, 0.60f, 450, 800, 2600 } };
        for (auto& sy : phrase)
        {
            const int start = (int) (sy.at * fs), count = (int) (sy.dur * fs);
            std::array<Biquad, 3> res;
            const std::array<BiquadCoeffs, 3> rc { bandPass (sy.f1, 6.0f, fs), bandPass (sy.f2, 9.0f, fs), bandPass (sy.f3, 10.0f, fs) };
            double phase = 0.0;
            for (int i = 0; i < count && start + i < len; ++i)
            {
                const double t = (double) i / fs;
                const double hz = sy.hz * (1.0 + 0.012 * std::sin (pi2 * 5.3 * t) * juce::jmin (1.0, t * 4.0));
                phase += hz / fs; if (phase >= 1.0) phase -= 1.0;
                const float buzz = (float) (2.0 * phase - 1.0) * 0.7f + noise() * 0.04f;
                const float env = (float) (juce::jmin (1.0, t / 0.03) * juce::jmin (1.0, (sy.dur - t) / 0.09));
                const float v = res[0].process (buzz, rc[0]) * 1.0f + res[1].process (buzz, rc[1]) * 0.55f + res[2].process (buzz, rc[2]) * 0.3f;
                L[start + i] += v * env * sy.level * 1.6f;
            }
            // each word starts with a short burst of breath, as a consonant would
            for (int i = 0; i < (int) (0.035 * fs) && start - i > 0; ++i) L[start - i] += noise() * 0.05f * sy.level * (1.0f - (float) i / (float) (0.035 * fs));
        }
    }
    else if (name == "clap")
    {
        len = juce::jmin (size, (int) (4.8 * fs));
        const auto bp = bandPass (1500.0f, 1.2f, fs);
        for (int hit = 0; hit < 2; ++hit)
        {
            Biquad f;
            const int start = (int) ((0.05 + hit * 2.4) * fs);
            for (int burst = 0; burst < 4; ++burst)
            {
                const int at = start + (int) (burst * 0.011 * fs);
                for (int i = 0; i < (int) (0.09 * fs) && at + i < len; ++i)
                    L[at + i] += f.process (noise(), bp) * (float) std::exp (-(double) i / fs * (burst == 3 ? 38.0 : 220.0)) * (hit == 0 ? 0.9f : 0.5f);
            }
        }
    }
    else    // "noise": steady hiss with one ringing frequency hidden in it, for finding by ear
    {
        len = juce::jmin (size, (int) (3.0 * fs));
        float b0 = 0.0f, b1 = 0.0f, b2 = 0.0f;
        for (int i = 0; i < len; ++i)
        {
            // white noise leaned towards pink (three one-pole stages, Paul Kellet's economy filter)
            const float w = noise();
            b0 = 0.99765f * b0 + w * 0.0990460f; b1 = 0.96300f * b1 + w * 0.2965164f; b2 = 0.57000f * b2 + w * 1.0526913f;
            L[i] = (b0 + b1 + b2 + w * 0.1848f) * 0.06f;
        }
        if (ringHz > 20.0f)
        {
            EQBandSettings ring; ring.enabled = true; ring.type = EQType::Bell; ring.freqHz = ringHz; ring.gainDb = 15.0f; ring.q = 9.0f; ring.design = 2;
            std::array<BiquadCoeffs, EQEngine::kMaxStages> c {};
            const int stages = EQEngine::computeStages (ring, fs, c);
            for (int k = 0; k < stages; ++k)
            {
                Biquad f;
                for (int pass = 0; pass < 2; ++pass)            // the first pass only settles the filter, so the loop joins up
                    for (int i = 0; i < len; ++i) { const float y = f.process (L[i], c[(size_t) k]); if (pass == 1) L[i] = y; }
            }
        }
    }
    // the ends of the loop meet at silence
    const int edge = juce::jmin (len / 8, (int) (0.006 * fs));
    for (int i = 0; i < edge; ++i) { const float g = (float) i / (float) edge; L[i] *= g; L[len - 1 - i] *= g; }
    loop.copyFrom (1, 0, loop, 0, 0, size);
    length.store (len);
}

PracticeBooth::Picture PracticeBooth::picture() const
{
    Picture p;
    const int len = length.load();
    if (! armed.load() || len <= 0 || mode.load() == (int) Mode::Capturing || loop.getNumSamples() < len) return p;
    const auto s = shown;
    const int slice = juce::jmax (1, len / kPoints), points = len / slice;

    juce::AudioBuffer<float> out (2, len);
    out.copyFrom (0, 0, loop, 0, 0, len); out.copyFrom (1, 0, loop, 1, 0, len);
    p.reductionDb.assign ((size_t) points, 0.0f);

    Compressor c; Reverb r;
    std::array<std::array<Biquad, 2>, EQEngine::kMaxStages> filters;
    std::array<BiquadCoeffs, EQEngine::kMaxStages> coeffs {};
    int stages = 0; BoothSettings last;
    const int block = juce::jmin (256, slice);
    if (s.tool == 1) c.prepare (fs, block, 2);
    if (s.tool == 3) r.prepare (fs, block, 2);
    if (s.tool != 0 && ! s.bypass)
        for (int pass = 0; pass < (s.tool == 3 ? 0 : 2); ++pass)      // the loop goes round: the first lap only brings the tool to where it would be (a reverb is drawn by its tail instead)
        {
            if (pass == 1) { out.copyFrom (0, 0, loop, 0, 0, len); out.copyFrom (1, 0, loop, 1, 0, len); }
            for (int at = 0; at < len; at += block)
            {
                const int n = juce::jmin (block, len - at);
                float* chans[2] = { out.getWritePointer (0, at), out.getWritePointer (1, at) };
                juce::AudioBuffer<float> view (chans, 2, n);
                apply (view, s, c, r, filters, coeffs, stages, last);
                if (s.tool == 1) { auto& slot = p.reductionDb[(size_t) juce::jmin (points - 1, at / slice)]; slot = juce::jmax (slot, std::abs (c.getGainReductionDb())); }
            }
        }

    auto measure = [&] (const juce::AudioBuffer<float>& b, std::vector<float>& env, float& peakDb, float& loudDb, float& crest)
    {
        env.assign ((size_t) points, 0.0f);
        double sum = 0.0; float peak = 0.0f;
        const float* d = b.getReadPointer (0);
        for (int i = 0; i < points * slice; ++i)
        {
            const float v = std::abs (d[i]);
            env[(size_t) (i / slice)] = juce::jmax (env[(size_t) (i / slice)], v);
            sum += (double) v * v; peak = juce::jmax (peak, v);
        }
        peakDb = juce::Decibels::gainToDecibels (peak, -120.0f);
        loudDb = juce::Decibels::gainToDecibels ((float) std::sqrt (sum / juce::jmax (1, points * slice)), -120.0f);
        crest = peakDb - loudDb;
    };
    measure (loop, p.before, p.peakBeforeDb, p.loudBeforeDb, p.crestBeforeDb);
    measure (out, p.after, p.peakAfterDb, p.loudAfterDb, p.crestAfterDb);
    auto spread = [] (const std::vector<float>& env)
    {
        std::vector<float> db;
        for (float v : env) if (v > 0.003f) db.push_back (juce::Decibels::gainToDecibels (v));
        if (db.size() < 8) return 0.0f;
        std::sort (db.begin(), db.end());
        return db[(size_t) ((double) (db.size() - 1) * 0.98)] - db[db.size() / 2];
    };
    p.spreadBeforeDb = spread (p.before); p.spreadAfterDb = spread (p.after);
    if (s.tool == 1)
    {
        double sum = 0.0;
        for (float g : p.reductionDb) { p.maxReductionDb = juce::jmax (p.maxReductionDb, g); sum += g; }
        p.averageReductionDb = (float) (sum / juce::jmax (1, points));
    }

    if (s.tool == 2)
    {
        auto hzAt = [] (int i) { return 20.0f * std::pow (1000.0f, (float) i / (float) (kCurvePoints - 1)); };
        BoothSettings shape = s; shape.eqSolo = false;
        std::array<BiquadCoeffs, EQEngine::kMaxStages> cc {}; int n = 0;
        designBand (shape, fs, cc, n);
        p.curveDb.assign (kCurvePoints, 0.0f);
        for (int i = 0; i < kCurvePoints; ++i) for (int k = 0; k < n; ++k) p.curveDb[(size_t) i] += EQEngine::magnitudeDb (cc[(size_t) k], hzAt (i), fs);

        // the loop's long-term spectrum after the band, on the same frequencies
        constexpr int order = 12, N = 1 << order;
        juce::dsp::FFT fft (order);
        juce::dsp::WindowingFunction<float> window ((size_t) N, juce::dsp::WindowingFunction<float>::hann);
        std::vector<float> frame ((size_t) N * 2), power ((size_t) N / 2, 0.0f);
        int frames = 0;
        for (int at = 0; at + N <= len; at += N / 2, ++frames)
        {
            std::copy (out.getReadPointer (0, at), out.getReadPointer (0, at) + N, frame.begin());
            std::fill (frame.begin() + N, frame.end(), 0.0f);
            window.multiplyWithWindowingTable (frame.data(), (size_t) N);
            fft.performFrequencyOnlyForwardTransform (frame.data());
            for (int k = 0; k < N / 2; ++k) power[(size_t) k] += frame[(size_t) k] * frame[(size_t) k];
        }
        p.spectrumDb.assign (kCurvePoints, -120.0f);
        if (frames > 0)
            for (int i = 0; i < kCurvePoints; ++i)
            {
                // each point gathers the bins between its neighbours (at least one), so the picture is as smooth at the top as at the bottom
                const float lo = hzAt (i) * 0.93f, hi = hzAt (i) * 1.075f;
                const int k0 = juce::jlimit (1, N / 2 - 1, (int) std::floor (lo * N / fs)), k1 = juce::jlimit (k0, N / 2 - 1, (int) std::ceil (hi * N / fs));
                double sum = 0.0; for (int k = k0; k <= k1; ++k) sum += power[(size_t) k];
                // shown the way analysers show sound: leaned 3 dB an octave, so even hiss draws as a level line and a ring stands up out of it
                p.spectrumDb[(size_t) i] = juce::Decibels::gainToDecibels ((float) std::sqrt (sum / (double) (frames * (k1 - k0 + 1))) / (float) (N / 4), -120.0f)
                                           + 10.0f * std::log10 (hzAt (i) / 1000.0f);
            }
    }

    if (s.tool == 3)
    {
        // one clap into the space, and how its tail falls away
        p.tailSeconds = juce::jlimit (1.0f, 4.0f, s.rvDecay * 1.3f + 0.3f);
        const int total = (int) (p.tailSeconds * fs);
        juce::AudioBuffer<float> tail (2, total);
        tail.clear();
        juce::Random rnd (7);
        for (int i = 0; i < (int) (0.004 * fs); ++i) { const float v = (rnd.nextFloat() * 2.0f - 1.0f) * 0.8f; tail.setSample (0, i, v); tail.setSample (1, i, v); }
        Reverb space; space.prepare (fs, 512, 2);
        auto wet = reverbSettings (s); wet.mix = 1.0f;
        space.setSettings (wet);
        for (int at = 0; at < total; at += 512)
        {
            const int n = juce::jmin (512, total - at);
            float* chans[2] = { tail.getWritePointer (0, at), tail.getWritePointer (1, at) };
            juce::AudioBuffer<float> view (chans, 2, n);
            space.process (view);
        }
        const int step = juce::jmax (1, total / kPoints);
        p.decayDb.assign ((size_t) (total / step), -120.0f);
        for (size_t k = 0; k < p.decayDb.size(); ++k)
            p.decayDb[k] = juce::Decibels::gainToDecibels (tail.getRMSLevel (0, (int) k * step, step), -120.0f);
        // the time to fall 60 dB, from the slope between 5 and 25 dB down (backward-integrated energy, clear of the clap itself)
        const int from = (int) (0.03 * fs) + (int) (s.rvPreMs * 0.001 * fs);
        std::vector<double> remaining ((size_t) total + 1, 0.0);
        const float* d = tail.getReadPointer (0);
        for (int i = total - 1; i >= 0; --i) remaining[(size_t) i] = remaining[(size_t) i + 1] + (i >= from ? (double) d[i] * d[i] : 0.0);
        const double full = remaining[(size_t) juce::jmin (from, total)];
        int t5 = -1, t25 = -1;
        if (full > 0.0)
            for (int i = from; i < total; ++i)
            {
                const double db = 10.0 * std::log10 (juce::jmax (1.0e-20, remaining[(size_t) i] / full));
                if (t5 < 0 && db <= -5.0) t5 = i;
                if (t25 < 0 && db <= -25.0) { t25 = i; break; }
            }
        if (t5 >= 0 && t25 > t5) p.rt60 = (float) ((double) (t25 - t5) / fs * 3.0);
    }
    return p;
}
}
