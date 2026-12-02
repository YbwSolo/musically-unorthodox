// MU Sound Lab: runs a test signal or a recording through ONE processor, exactly as the plugin runs it, so the
// result can be measured outside a host. tools/soundlab/audit.py drives it and does the measuring.
//   MUSoundLab <in.f32> <out.f32> <module> [name=value ...]
// Files are raw 32-bit floats: mono in, stereo out (interleaved). fs=<rate> sets the sample rate (default 48000),
// block=<n> the block size (default 256). Prints the processor's reported latency and its cost.
// Modules: comp, sat, eq, deess, tune, reverb, echo, doubler, limit, clip, gate, none (delay-free pass, for checking the lab itself)
#include <juce_core/juce_core.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <chrono>
#include "dsp/LoudnessMeter.h"
#include "dsp/Compressor.h"
#include "dsp/Saturator.h"
#include "dsp/EQEngine.h"
#include "dsp/DeEsser.h"
#include "dsp/Tuner.h"
#include "dsp/Reverb.h"
#include "dsp/Echo.h"
#include "dsp/Doubler.h"
#include "dsp/Maximizer.h"
#include "dsp/Clipper.h"
#include "dsp/Gate.h"

using namespace mu;

int main (int argc, char** argv)
{
    if (argc < 4) { std::printf ("usage: MUSoundLab in.f32 out.f32 module [name=value ...]\n"); return 2; }
    juce::MemoryBlock data;
    if (! juce::File (argv[1]).loadFileAsData (data)) { std::printf ("cannot read %s\n", argv[1]); return 2; }
    const int n = (int) (data.getSize() / sizeof (float));
    juce::AudioBuffer<float> b (2, n);
    b.copyFrom (0, 0, (const float*) data.getData(), n);
    b.copyFrom (1, 0, (const float*) data.getData(), n);
    const juce::String module (argv[3]);
    juce::StringPairArray opt;
    for (int i = 4; i < argc; ++i) { const juce::String a (argv[i]); opt.set (a.upToFirstOccurrenceOf ("=", false, false), a.fromFirstOccurrenceOf ("=", false, false)); }
    auto num = [&opt] (const char* name, float fallback) { return opt.containsKey (name) ? opt[name].getFloatValue() : fallback; };
    auto on = [&num] (const char* name, bool fallback) { return num (name, fallback ? 1.0f : 0.0f) > 0.5f; };
    const double fs = num ("fs", 48000.0f);
    const int block = (int) num ("block", 256.0f);
    int latency = 0;

    Compressor comp; Saturator sat; EQEngine eq; DeEsser deess; Tuner tuner; Reverb reverb; Echo echo; Doubler doubler; Maximizer limiter; Clipper clip; Gate gate;
    if (module == "comp")
    {
        comp.prepare (fs, block, 2);
        CompressorSettings s; s.enabled = true; s.thresholdDb = num ("thr", -18.0f); s.ratio = num ("ratio", 4.0f); s.attackMs = num ("att", 10.0f); s.releaseMs = num ("rel", 120.0f);
        s.kneeDb = num ("knee", 6.0f); s.style = (CompStyle) (int) num ("style", 0); s.sidechainHpHz = num ("schp", 20.0f); s.autoMakeup = on ("makeup", false); s.makeupDb = num ("gain", 0.0f); s.mix = num ("mix", 1.0f);
        comp.setSettings (s);
    }
    else if (module == "sat")
    {
        sat.prepare (fs, block, 2);
        SaturatorSettings s; s.enabled = true; s.driveDb = num ("drive", 6.0f); s.mix = num ("mix", 1.0f); s.type = (int) num ("type", 0); s.quality = (int) num ("engine", 1);
        sat.setSettings (s); latency = sat.latencyFor (s.quality);
    }
    else if (module == "eq")
    {
        eq.prepare (fs, block, 2);
        EQBandSettings s; s.enabled = true; s.type = (EQType) (int) num ("type", 0); s.freqHz = num ("freq", 1000.0f); s.gainDb = num ("gain", 6.0f); s.q = num ("q", 1.0f);
        s.slope = (int) num ("slope", 0); s.design = (int) num ("engine", 1); s.dynamic = on ("dyn", false); s.thresholdDb = num ("thr", -30.0f); s.rangeDb = num ("range", -6.0f);
        eq.setBand ((int) num ("band", 0), s);
    }
    else if (module == "deess")
    {
        deess.prepare (fs, block, 2);
        DeEsserSettings s; s.enabled = true; s.freqHz = num ("freq", 6000.0f); s.thresholdDb = num ("thr", -30.0f); s.rangeDb = num ("range", 6.0f); s.splitBand = on ("split", true); s.design = (int) num ("design", 1.0f);
        deess.setSettings (s);
    }
    else if (module == "tune")
    {
        tuner.prepare (fs, block, 2);
        TunerSettings s; s.enabled = true; s.key = (int) num ("key", 0); s.scale = (int) num ("scale", 0); s.speedMs = num ("speed", 40.0f); s.keepVibrato = num ("vibrato", 0.6f);
        s.hold = num ("hold", 0.3f); s.amount = num ("amount", 1.0f); s.flexCents = num ("flex", 0.0f); s.humanise = num ("humanise", 0.0f); s.keepSlides = num ("slides", 0.0f);
        s.lowLatency = on ("lowlat", false); s.formantSemis = num ("formant", 0.0f);
        tuner.setSettings (s); latency = tuner.getLatencySamples();
    }
    else if (module == "reverb")
    {
        reverb.prepare (fs, block, 2);
        ReverbSettings s; s.enabled = true; s.autoTime = false; s.decaySeconds = num ("decay", 1.2f); s.mix = num ("mix", 1.0f); s.duck = num ("duck", 0.0f); s.type = (int) num ("type", 1);
        s.preDelayMs = num ("predelay", 0.0f); s.tone = num ("tone", 0.5f); s.lowCutHz = num ("lowcut", 180.0f); s.width = num ("width", 1.0f); s.size = num ("size", 1.0f);
        s.diffusion = num ("diffusion", 0.8f); s.modDepth = num ("mod", 0.3f); s.modRate = num ("rate", 0.6f); s.lowDecay = num ("lowdecay", 1.0f); s.early = num ("early", 0.5f);
        reverb.setSettings (s);
    }
    else if (module == "echo")
    {
        echo.prepare (fs, block, 2);
        EchoSettings s; s.enabled = true; s.sync = false; s.timeMs = num ("time", 250.0f); s.mix = num ("mix", 1.0f); s.feedback = num ("fb", 0.35f); s.tone = num ("tone", 0.45f);
        s.width = num ("width", 0.7f); s.duck = num ("duck", 0.0f); s.style = (int) num ("style", 0); s.pattern = (int) num ("pattern", 1); s.drive = num ("drive", 0.3f); s.wobble = num ("wobble", 0.0f);
        echo.setSettings (s);
    }
    else if (module == "doubler")
    {
        doubler.prepare (fs, block, 2);
        DoublerSettings s; s.enabled = true; s.mix = num ("mix", 0.5f); s.detuneCents = num ("detune", 9.0f); s.timing = num ("timing", 0.5f); s.width = num ("width", 1.0f); s.voices = (int) num ("voices", 0);
        doubler.setSettings (s);
    }
    else if (module == "limit")
    {
        limiter.prepare (fs, block, 2); limiter.setActive (true); limiter.setEnabled (true); limiter.setGainDb (num ("gain", 6.0f)); limiter.setCeilingDb (num ("ceiling", -1.0f));
        latency = limiter.getLatencySamples();
    }
    else if (module == "clip")
    {
        clip.prepare (fs, block, 2); clip.setActive (true); clip.setEnabled (true); clip.setThresholdDb (num ("thr", -6.0f)); clip.setSoftness (num ("soft", 0.5f));
        latency = clip.getLatencySamples();
    }
    else if (module == "gate")
    {
        gate.prepare (fs, block, 2);
        GateSettings s; s.enabled = true; s.design = (int) num ("engine", 1) >= 3 ? 2 : 1; s.thresholdDb = num ("thr", -50.0f); s.rangeDb = num ("range", 20.0f); s.attackMs = num ("att", 1.5f); s.releaseMs = num ("rel", 120.0f); s.holdMs = num ("hold", 40.0f);
        gate.setSettings (s);
    }
    else if (module == "meter")
    {
        // the plugin's own loudness meter read over the file, to check it against another implementation of BS.1770
        LoudnessMeter meter; meter.prepare (fs, block, 2);
        for (int start = 0; start < n; start += block)
        {
            juce::AudioBuffer<float> v (b.getArrayOfWritePointers(), 2, start, juce::jmin (block, n - start));
            meter.process (v);
            if ((start / block) % 64 == 0) meter.readIntegrated();
        }
        meter.readIntegrated();
        std::printf ("{\"module\":\"meter\",\"integrated_lufs\":%.3f,\"true_peak_dbtp\":%.3f,\"sample_peak_db\":%.3f}\n", meter.getIntegrated(), meter.getTruePeakHold(), meter.getSamplePeakHold());
        return 0;
    }
    else if (module != "none") { std::printf ("unknown module %s\n", argv[3]); return 2; }

    juce::ScopedNoDenormals noDenormals;
    const auto t0 = std::chrono::steady_clock::now();
    for (int start = 0; start < n; start += block)
    {
        const int len = juce::jmin (block, n - start);
        juce::AudioBuffer<float> v (b.getArrayOfWritePointers(), 2, start, len);
        if      (module == "comp")    comp.process (v);
        else if (module == "sat")     sat.process (v);
        else if (module == "eq")      eq.process (v);
        else if (module == "deess")   deess.process (v);
        else if (module == "tune")    tuner.process (v);
        else if (module == "reverb")  reverb.process (v);
        else if (module == "echo")    echo.process (v);
        else if (module == "doubler") doubler.process (v);
        else if (module == "limit")   limiter.process (v);
        else if (module == "clip")    clip.process (v);
        else if (module == "gate")    gate.process (v);
    }
    const double seconds = std::chrono::duration<double> (std::chrono::steady_clock::now() - t0).count();
    if (module == "tune") latency = tuner.getLatencySamples();
    if (module == "sat")  latency = sat.getLatencySamples();
    // cost: what share of real time this one processor needed for stereo audio on this machine
    std::printf ("{\"module\":\"%s\",\"latency\":%d,\"fs\":%.0f,\"realtime_percent\":%.4f}\n", argv[3], latency, fs, 100.0 * seconds / ((double) n / fs));

    juce::File out (argv[2]);
    out.deleteFile();
    juce::FileOutputStream stream (out);
    juce::HeapBlock<float> inter ((size_t) n * 2);
    for (int i = 0; i < n; ++i) { inter[(size_t) i * 2] = b.getSample (0, i); inter[(size_t) i * 2 + 1] = b.getSample (1, i); }
    stream.write (inter.getData(), (size_t) n * 2 * sizeof (float));
    return 0;
}
