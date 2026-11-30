// Null test between two versions of the plugin: does a song saved with one sound the same in the other?
//   MUNullLab in.f32 out.f32 preset=<chain preset> save=<state file>     set it up, render, save the state as a host would
//   MUNullLab in.f32 out.f32 load=<state file>                           open that saved state, render
// in: mono float32 at 48 kHz. out: stereo float32. Uses only what build 26 and 2.0 both have.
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
    if (argc < 4) { std::printf ("usage: MUNullLab in.f32 out.f32 (preset=name save=file | load=file)\n"); return 2; }
    juce::ScopedJuceInitialiser_GUI init;
    const double fs = 48000.0;
    const int block = 512;
    juce::MemoryBlock data;
    if (! juce::File (argv[1]).loadFileAsData (data)) return 2;
    const auto* in = (const float*) data.getData();
    const int len = (int) (data.getSize() / sizeof (float));
    juce::StringPairArray opt;
    for (int i = 3; i < argc; ++i) { const juce::String a (argv[i]); opt.set (a.upToFirstOccurrenceOf ("=", false, false), a.fromFirstOccurrenceOf ("=", false, false)); }

    LabHead head;
    MUProcessor proc;
    proc.setPlayConfigDetails (2, 2, fs, block);
    proc.prepareToPlay (fs, block);
    proc.setPlayHead (&head);

    juce::MidiBuffer midi;
    juce::AudioBuffer<float> buffer (2, block);
    std::unique_ptr<juce::FileOutputStream> record;
    auto play = [&] (int from, int count)
    {
        for (int at = from; at < from + count; at += block)
        {
            for (int i = 0; i < block; ++i) { const float s = in[(at + i) % len]; buffer.setSample (0, i, s); buffer.setSample (1, i, s); }
            proc.processBlock (buffer, midi);
            if (record != nullptr) for (int i = 0; i < block; ++i) { record->writeFloat (buffer.getSample (0, i)); record->writeFloat (buffer.getSample (1, i)); }
            head.seconds += (double) block / fs;
            proc.pumpAnalysis();
            if ((at / block) % 10 == 0) juce::MessageManager::getInstance()->runDispatchLoopUntil (1);
        }
        juce::MessageManager::getInstance()->runDispatchLoopUntil (200);
    };

    if (opt.containsKey ("load"))
    {
        juce::MemoryBlock state;
        if (! juce::File (opt["load"]).loadFileAsData (state)) { std::printf ("cannot read the state\n"); return 2; }
        proc.setStateInformation (state.getData(), (int) state.getSize());
    }
    else
    {
        proc.setParam (ids::role, opt.containsKey ("role") ? opt["role"].getFloatValue() : (float) Role::Vocal);
        play (0, (int) (30.0 * fs));
        const int index = findChainPreset (opt["preset"]);
        if (index < 0) { std::printf ("no chain preset called %s\n", opt["preset"].toRawUTF8()); return 2; }
        proc.applyChainPreset (index);
        juce::MessageManager::getInstance()->runDispatchLoopUntil (300);
        juce::MemoryBlock state;
        proc.getStateInformation (state);
        juce::File (opt["save"]).replaceWithData (state.getData(), state.getSize());
    }
    head.seconds = 0.0;
    play (0, (int) (6.0 * fs));                  // long enough for every smoothed setting to arrive
    head.seconds = 0.0;
    juce::File out (argv[2]);
    out.deleteFile();
    record = out.createOutputStream();
    play (0, (len / block) * block);
    record->flush(); record.reset();
    std::printf ("{\"latency\": %d, \"comp_threshold\": %.3f, \"comp_ratio\": %.3f}\n", proc.getLatencySamples(), (double) proc.getParam (ids::compThreshold), (double) proc.getParam (ids::compRatio));
    return 0;
}
