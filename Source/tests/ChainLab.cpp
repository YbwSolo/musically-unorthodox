// A recording through the whole plugin, set up the way a student would set it up, outside a host: the engine's
// answer to "what would MU do to this vocal", for measuring against a reference and for checking that the
// chain treats a quiet recording and a loud one alike.
//   MUChainLab <in.f32 mono 48 kHz> <out.f32 stereo> [preset=<chain preset name>] [gain=<dB on the way in>]
//              [engine=<n>] [role=<n>] [listen=<seconds>] [set=id:value,id:value]
// It plays the recording to the plugin first (as the student would before loading a preset, so thresholds are
// fitted to its level), loads the preset, applies any settings given by hand, then renders the recording from
// the start. Prints one line of JSON: loudness in and out, true peak, how hard each stage worked, the delay.
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_events/juce_events.h>
#include <cstdio>
#include "PluginProcessor.h"

using namespace mu;

struct LabHead : juce::AudioPlayHead
{
    double seconds = 0.0;
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo p;
        p.setBpm (120.0); p.setIsPlaying (true); p.setTimeInSeconds (seconds); p.setTimeInSamples ((juce::int64) (seconds * 48000.0)); p.setPpqPosition (seconds * 2.0);
        return p;
    }
};

int main (int argc, char** argv)
{
    if (argc < 3) { std::printf ("usage: MUChainLab in.f32 out.f32 [preset=name] [gain=dB] [engine=n] [role=n] [listen=s] [set=id:value,...]\n"); return 2; }
    juce::ScopedJuceInitialiser_GUI init;
    const double fs = 48000.0;
    const int block = 512;
    juce::MemoryBlock data;
    if (! juce::File (argv[1]).loadFileAsData (data)) { std::printf ("cannot read %s\n", argv[1]); return 2; }
    const auto* in = (const float*) data.getData();
    const int len = (int) (data.getSize() / sizeof (float));
    juce::StringPairArray opt;
    for (int i = 3; i < argc; ++i) { const juce::String a (argv[i]); opt.set (a.upToFirstOccurrenceOf ("=", false, false), a.fromFirstOccurrenceOf ("=", false, false)); }
    const float gain = juce::Decibels::decibelsToGain (opt.containsKey ("gain") ? opt["gain"].getFloatValue() : 0.0f);

    LabHead head;
    MUProcessor proc;
    proc.setPlayConfigDetails (2, 2, fs, block);
    proc.prepareToPlay (fs, block);
    proc.setPlayHead (&head);
    proc.setParam (ids::role, opt.containsKey ("role") ? opt["role"].getFloatValue() : (float) Role::Vocal);
    proc.setEngineVersion (opt.containsKey ("engine") ? opt["engine"].getIntValue() : kEngineNewest);

    juce::MidiBuffer midi;
    juce::AudioBuffer<float> buffer (2, block);
    std::unique_ptr<juce::FileOutputStream> record;
    double compSum = 0.0, essSum = 0.0, gateSum = 0.0, compMax = 0.0; int blocks = 0;
    auto play = [&] (int from, int count)
    {
        for (int at = from; at < from + count; at += block)
        {
            for (int i = 0; i < block; ++i) { const float s = in[(at + i) % len] * gain; buffer.setSample (0, i, s); buffer.setSample (1, i, s); }
            proc.processBlock (buffer, midi);
            if (record != nullptr)
            {
                for (int i = 0; i < block; ++i) { record->writeFloat (buffer.getSample (0, i)); record->writeFloat (buffer.getSample (1, i)); }
                const double c = std::abs (proc.getCompressor().getGainReductionDb());
                compSum += c; compMax = juce::jmax (compMax, c); essSum += std::abs (proc.getDeEsser().getGainReductionDb()); gateSum += std::abs (proc.getGate().getGainReductionDb()); ++blocks;
            }
            head.seconds += (double) block / fs;
            proc.pumpAnalysis();
            proc.lateFitTick();
            if ((at / block) % 10 == 0) juce::MessageManager::getInstance()->runDispatchLoopUntil (1);
        }
        juce::MessageManager::getInstance()->runDispatchLoopUntil (200);
    };

    const double listen = opt.containsKey ("listen") ? opt["listen"].getDoubleValue() : 12.0;
    play (0, (int) (listen * fs));
    const float lufsIn = proc.getLoudness().getShortTerm();
    juce::String loaded;
    if (opt.containsKey ("preset"))
    {
        const int index = findChainPreset (opt["preset"]);
        if (index < 0) { std::printf ("no chain preset called %s\n", opt["preset"].toRawUTF8()); return 2; }
        loaded = proc.applyChainPreset (index);
    }
    for (auto& pair : juce::StringArray::fromTokens (opt["set"], ",", ""))
    {
        const auto id = pair.upToFirstOccurrenceOf (":", false, false);
        if (proc.apvts.getParameter (id) != nullptr) proc.setParam (id, pair.fromFirstOccurrenceOf (":", false, false).getFloatValue());
        else { std::printf ("no parameter called %s\n", id.toRawUTF8()); return 2; }
    }
    play (0, (int) (4.0 * fs));                 // long enough for every smoothed setting to arrive
    proc.resetMeters();
    juce::File out (argv[2]);
    out.deleteFile();
    record = out.createOutputStream();
    const int total = (len / block) * block;
    play (0, total);
    record->flush(); record.reset();

    auto* o = new juce::DynamicObject();
    o->setProperty ("seconds", (double) total / fs);
    o->setProperty ("latency", proc.getLatencySamples());
    o->setProperty ("engine", proc.getEngineVersion());
    o->setProperty ("lufs_in_when_fitted", lufsIn);
    o->setProperty ("lufs_out", proc.getLoudness().getIntegrated());
    o->setProperty ("true_peak_out", proc.getLoudness().getTruePeakHold());
    o->setProperty ("comp_reduction_avg_db", blocks > 0 ? compSum / blocks : 0.0);
    o->setProperty ("comp_reduction_max_db", compMax);
    o->setProperty ("deess_reduction_avg_db", blocks > 0 ? essSum / blocks : 0.0);
    o->setProperty ("gate_reduction_avg_db", blocks > 0 ? gateSum / blocks : 0.0);
    o->setProperty ("fit_pending", proc.isFitPending());
    o->setProperty ("comp_threshold", proc.getParam (ids::compThreshold));
    o->setProperty ("deess_threshold", proc.getParam (ids::dsThreshold));
    o->setProperty ("gate_threshold", proc.getParam (ids::gateThreshold));
    o->setProperty ("preset", loaded);
    std::printf ("%s\n", juce::JSON::toString (juce::var (o), true).toRawUTF8());
    return 0;
}
