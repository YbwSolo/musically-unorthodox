#include "Stutter.h"
#include <cmath>

namespace mu
{
void Stutter::prepare (double sampleRate)
{
    const bool same = std::abs (sampleRate - fs) < 0.5 && ! capture.empty();
    if (same) return;
    // a run that was already built is carried over to the new sample rate
    const auto kept = toState();
    const double bpm = builtBpm;
    fs = sampleRate;
    mode.store (Idle);
    capture.assign ((size_t) (kMaxCaptureSeconds * fs), 0.0f);
    capturedSamples.store (0);
    found.clear();
    if (kept.getSize() > 0) fromState (kept.getData(), kept.getSize(), bpm > 0.0 ? bpm : 120.0);
}

void Stutter::process (juce::AudioBuffer<float>& buffer, bool playing, bool haveTime, double songSeconds) noexcept
{
    const int n = buffer.getNumSamples(), channels = buffer.getNumChannels();
    if (n <= 0 || channels <= 0) return;
    const int m = mode.load (std::memory_order_acquire);
    if (m == Capturing)
    {
        const int at = capturedSamples.load (std::memory_order_relaxed);
        if (at == 0)
        {
            // armed: nothing is kept until there is something to hear, so silence before the phrase does not use up the room
            float peak = 0.0f;
            for (int ch = 0; ch < channels; ++ch) peak = juce::jmax (peak, buffer.getMagnitude (ch, 0, n));
            if (peak < 0.003f) { captureStartKnown.store (false, std::memory_order_relaxed); goto play; }
        }
        if (! captureStartKnown.load (std::memory_order_relaxed))
        {
            captureStartSeconds.store (haveTime ? songSeconds : 0.0);
            capturedWhilePlaying.store (playing && haveTime);
            captureStartKnown.store (true);
        }
        // stopping the song ends the capture: play the phrase, press stop
        if (capturedWhilePlaying.load (std::memory_order_relaxed) && ! playing && at > 0) { mode.store (Idle, std::memory_order_release); goto play; }
        const int take = juce::jmin (n, (int) capture.size() - at);
        const float* l = buffer.getReadPointer (0);
        const float* r = buffer.getReadPointer (channels > 1 ? 1 : 0);
        for (int i = 0; i < take; ++i) capture[(size_t) (at + i)] = 0.5f * (l[i] + r[i]);
        capturedSamples.store (at + take, std::memory_order_release);
        if (take < n) mode.store (Idle, std::memory_order_release);              // full: that is the whole phrase
    }
    else if (m == Stopping) mode.store (Idle, std::memory_order_release);        // this thread has let go of the capture

play:
    const int audition = auditionAt.load (std::memory_order_relaxed);
    const bool inSong = clipOn.load (std::memory_order_relaxed) && playing && haveTime;
    if (audition < 0 && ! inSong) return;
    const juce::SpinLock::ScopedTryLockType lock (clipLock);
    if (! lock.isLocked()) return;                                               // a new run is being swapped in: next block
    const int length = (int) clipL.size();
    if (length == 0) { auditionAt.store (-1); return; }
    const int from = audition >= 0 ? audition : (int) std::llround ((songSeconds - clipStartSeconds.load (std::memory_order_relaxed)) * fs);
    if (from < length && from + n > 0)
    {
        float* l = buffer.getWritePointer (0);
        float* r = channels > 1 ? buffer.getWritePointer (1) : nullptr;
        for (int i = juce::jmax (0, -from); i < n && from + i < length; ++i)
        {
            if (r != nullptr) { l[i] += clipL[(size_t) (from + i)]; r[i] += clipR[(size_t) (from + i)]; }
            else l[i] += 0.5f * (clipL[(size_t) (from + i)] + clipR[(size_t) (from + i)]);
        }
    }
    if (audition >= 0) auditionAt.store (audition + n >= length ? -1 : audition + n);
}

void Stutter::startCapture()
{
    if (mode.load() != Idle) return;
    capturedSamples.store (0);
    captureStartKnown.store (false);
    found.clear();
    mode.store (Capturing, std::memory_order_release);
}

void Stutter::stopCapture()
{
    int expected = Capturing;
    if (mode.compare_exchange_strong (expected, Stopping)) stoppedAt = juce::Time::getMillisecondCounter();
}

void Stutter::settle()
{
    int expected = Stopping;
    if (mode.load() == Stopping && juce::Time::getMillisecondCounter() - stoppedAt > 300) mode.compare_exchange_strong (expected, Idle);
}

void Stutter::setCaptureForTest (const std::vector<float>& mono, double songStartSeconds)
{
    mode.store (Idle);
    const size_t n = juce::jmin (mono.size(), capture.size());
    std::copy (mono.begin(), mono.begin() + (long) n, capture.begin());
    capturedSamples.store ((int) n);
    captureStartSeconds.store (songStartSeconds);
    capturedWhilePlaying.store (true);
    found.clear();
}

std::vector<float> Stutter::overview (int points) const
{
    std::vector<float> out ((size_t) juce::jmax (1, points), 0.0f);
    const int n = capturedSamples.load();
    if (n <= 0 || mode.load() == Capturing) return out;
    for (int p = 0; p < (int) out.size(); ++p)
    {
        const int a = (int) ((juce::int64) n * p / (int) out.size()), b = juce::jmax (a + 1, (int) ((juce::int64) n * (p + 1) / (int) out.size()));
        float peak = 0.0f;
        for (int i = a; i < b && i < n; ++i) peak = juce::jmax (peak, std::abs (capture[(size_t) i]));
        out[(size_t) p] = peak;
    }
    return out;
}

// Where sounds begin. This is the shape of the loudness, not word recognition: a new sound is where the level
// climbs sharply out of something quieter. It finds the starts of most words and of hard consonants inside them;
// it does not know what the words are, and the slice can always be set by hand.
//
// Two things a singer's track needs. A breath is a sound too, and after compression it is not a quiet one, but
// nobody wants a breath repeated: a sound that is nearly all hiss (almost nothing below 1 kHz) and is not among
// the loudest in the phrase is left out. And a sound that swells in slowly is marked where it becomes audible,
// not where it leaves the noise floor, so the repeats have the body of the sound in them.
void Stutter::detect()
{
    found.clear();
    const int n = capturedSamples.load();
    if (n <= 0 || mode.load() != Idle) return;
    const int hop = juce::jmax (1, (int) (fs * 0.005)), frame = hop * 2;
    const int frames = (n - frame) / hop;
    if (frames < 8) return;
    std::vector<float> db ((size_t) frames), share ((size_t) frames);
    float loudest = -120.0f;
    for (int f = 0; f < frames; ++f)
    {
        double sum = 0.0;
        for (int i = 0; i < frame; ++i) { const float v = capture[(size_t) (f * hop + i)]; sum += (double) v * v; }
        db[(size_t) f] = (float) (10.0 * std::log10 (sum / frame + 1.0e-12));
        loudest = juce::jmax (loudest, db[(size_t) f]);
    }
    {
        // how much of each frame's energy is below 1 kHz, through two gentle low-pass stages
        const float k = 1.0f - std::exp (-2.0f * juce::MathConstants<float>::pi * 1000.0f / (float) fs);
        float a = 0.0f, b = 0.0f;
        std::vector<double> lowHop ((size_t) frames + 2, 0.0), allHop ((size_t) frames + 2, 0.0);
        for (int i = 0; i < (frames + 1) * hop && i < n; ++i)
        {
            const float v = capture[(size_t) i];
            a += k * (v - a); b += k * (a - b);
            lowHop[(size_t) (i / hop)] += (double) b * b;
            allHop[(size_t) (i / hop)] += (double) v * v;
        }
        for (int f = 0; f < frames; ++f)
            share[(size_t) f] = (float) ((lowHop[(size_t) f] + lowHop[(size_t) f + 1]) / (allHop[(size_t) f] + allHop[(size_t) f + 1] + 1.0e-12));
    }
    const float floorDb = loudest - 35.0f;
    std::vector<int> starts;
    int last = -1000;
    for (int f = 1; f < frames; ++f)
    {
        float before = 0.0f;
        for (int k = 1; k <= 8 && f - k >= 0; ++k) before = (k == 1 ? db[(size_t) (f - k)] : juce::jmin (before, db[(size_t) (f - k)]));
        const bool first = starts.empty() && db[(size_t) f] > floorDb && (f < 2 || db[(size_t) (f - 1)] <= floorDb);
        if ((db[(size_t) f] > floorDb && db[(size_t) f] - before >= 9.0f && f - last >= 18) || first)
        {
            int at = f;                                         // walk back to where the climb began
            while (at > 0 && at > f - 6 && db[(size_t) (at - 1)] < db[(size_t) at] - 1.0f) --at;
            if (starts.empty() || at - starts.back() >= 12) { starts.push_back (at); last = f; }
        }
    }
    // a sound that is still climbing when the next mark comes is one sound that swelled in, not two
    for (size_t s = 0; s + 1 < starts.size();)
    {
        int peakAt = starts[s];
        for (int f = starts[s]; f < starts[s + 1]; ++f) if (db[(size_t) f] >= db[(size_t) peakAt]) peakAt = f;
        if (peakAt >= starts[s + 1] - 3) starts.erase (starts.begin() + (long) s + 1); else ++s;
    }
    for (size_t s = 0; s < starts.size(); ++s)
    {
        const int a = starts[s], limit = s + 1 < starts.size() ? starts[s + 1] : frames;
        float peak = -120.0f;
        int end = limit, quiet = 0, peakAt = a;
        for (int f = a; f < limit; ++f)
        {
            if (db[(size_t) f] > peak) { peak = db[(size_t) f]; peakAt = f; }
            if (db[(size_t) f] < juce::jmax (floorDb, peak - 30.0f)) { if (++quiet >= 12) { end = f - 11; break; } } else quiet = 0;
        }
        // a breath, or hiss between words: nearly nothing below 1 kHz around its loudest moment, and not one of the loud sounds
        float low = 0.0f; int counted = 0;
        for (int f = juce::jmax (a, peakAt - 6); f < juce::jmin (end, peakAt + 6); ++f) { low += share[(size_t) f]; ++counted; }
        if (counted > 0 && low / (float) counted < 0.2f && peak < loudest - 6.0f) continue;
        if (peak < loudest - 26.0f) continue;                   // too faint to be worth repeating
        // where it becomes audible: within 12 dB of its own loudest moment, less 10 ms
        int begin = a;
        for (int f = a; f <= peakAt; ++f) if (db[(size_t) f] >= peak - 12.0f) { begin = juce::jmax (a, f - 2); break; }
        const double start = (double) begin * hop / fs, length = juce::jmin (kMaxSliceSeconds, (double) (end - begin) * hop / fs);
        if (length >= 0.04) found.push_back ({ start, length });
    }
}

void Stutter::chooseSlice (double startSeconds, double lengthSeconds)
{
    const int n = capturedSamples.load();
    if (n <= 0 || mode.load() != Idle) return;
    const double total = (double) n / fs;
    slice.start = juce::jlimit (0.0, juce::jmax (0.0, total - 0.02), startSeconds);
    slice.length = juce::jlimit (0.02, juce::jmin (kMaxSliceSeconds, total - slice.start), lengthSeconds);
    const int a = (int) (slice.start * fs), len = juce::jmin (n - a, (int) (slice.length * fs));
    sliceAudio.assign (capture.begin() + a, capture.begin() + a + juce::jmax (0, len));
    sliceSongSeconds = captureStartSeconds.load() + slice.start;
    slicePlaced = capturedWhilePlaying.load();
}

juce::String Stutter::build (const StutterSettings& wanted, double bpm)
{
    current = wanted;
    current.repeats = juce::jlimit (1, 16, wanted.repeats);
    current.stepBeats = juce::jlimit (1.0f / 32.0f, 2.0f, wanted.stepBeats);
    current.gate = juce::jlimit (0.2f, 1.0f, wanted.gate);
    current.fadeIn = juce::jlimit (0.0f, 1.0f, wanted.fadeIn);
    current.speedUp = juce::jlimit (0.0f, 1.0f, wanted.speedUp);
    current.pitchRise = juce::jlimit (-12.0f, 12.0f, wanted.pitchRise);
    current.spread = juce::jlimit (0.0f, 1.0f, wanted.spread);
    current.levelDb = juce::jlimit (-24.0f, 6.0f, wanted.levelDb);
    if (sliceAudio.empty()) { clipOn.store (false); return "Capture a phrase and choose the sound to repeat first."; }
    builtBpm = bpm;

    const double step = (double) current.stepBeats * 60.0 / juce::jlimit (40.0, 300.0, bpm);
    // The run is `repeats` steps long and stays on the song's grid. Speeding up does what a drummer does with a
    // roll: the later steps are played as two hits, then four, in the same time.
    auto hitsIn = [&] (int k, int count) { return 1 << (int) std::lround (2.0 * current.speedUp * (count > 1 ? (double) k / (count - 1) : 0.0)); };
    int count = current.repeats;
    while (count > 1 && slicePlaced && sliceSongSeconds - count * step < 0.0) --count;
    const double total = count * step;
    juce::String note;
    if (slicePlaced && sliceSongSeconds - total < 0.0)
    {
        clipOn.store (false);
        { const juce::SpinLock::ScopedLockType lock (clipLock); clipL.clear(); clipR.clear(); }
        clipLength.store (0);
        return "There is no room before this sound: it is too close to the start of the song for even one repeat.";
    }
    if (count < current.repeats) note = " Only " + juce::String (count) + " steps fit before the start of the song.";
    int hits = 0;
    for (int k = 0; k < count; ++k) hits += hitsIn (k, count);
    builtHits = hits;

    const int length = (int) std::ceil (total * fs);
    std::vector<float> left ((size_t) length, 0.0f), right ((size_t) length, 0.0f);
    const float level = juce::Decibels::decibelsToGain (current.levelDb);
    const int source = (int) sliceAudio.size();
    int hit = 0;
    for (int k = 0; k < count; ++k)
    {
        const int inStep = hitsIn (k, count);
        const double hitLength = step / inStep;
        for (int j = 0; j < inStep; ++j, ++hit)
        {
            const double ratio = std::pow (2.0, (double) current.pitchRise * (1.0 - (double) hit / hits) / 12.0);
            const int sounding = juce::jmin ((int) (hitLength * current.gate * fs), (int) ((source - 2) / ratio));
            const int begin = (int) std::llround ((k * step + j * hitLength) * fs);
            const float grow = (1.0f - current.fadeIn) + current.fadeIn * (float) std::pow ((double) (hit + 1) / (hits + 1), 1.5);
            const float pan = (hit % 2 == 0 ? -1.0f : 1.0f) * current.spread;
            const float gl = level * grow * (pan > 0.0f ? 1.0f - pan : 1.0f), gr = level * grow * (pan < 0.0f ? 1.0f + pan : 1.0f);
            const int in = juce::jlimit (1, juce::jmax (1, sounding / 4), (int) (0.003 * fs)), out = juce::jlimit (1, juce::jmax (1, sounding / 3), (int) (0.008 * fs));
            const int span = juce::jmin (source - 1, (int) (sounding * ratio));            // backwards plays the same stretch of the word, end first
            for (int i = 0; i < sounding && begin + i < length; ++i)
            {
                const double p = i * ratio;
                const int i0 = (int) p;
                const float frac = (float) (p - i0);
                const int a = current.reverse ? span - i0 : i0, b = current.reverse ? juce::jmax (0, a - 1) : juce::jmin (source - 1, a + 1);
                const float s = sliceAudio[(size_t) juce::jlimit (0, source - 1, a)] * (1.0f - frac) + sliceAudio[(size_t) juce::jlimit (0, source - 1, b)] * frac;
                const float env = juce::jmin (1.0f, (float) i / in) * juce::jmin (1.0f, (float) (sounding - 1 - i) / out);
                left[(size_t) (begin + i)] += s * env * gl;
                right[(size_t) (begin + i)] += s * env * gr;
            }
        }
    }
    {
        const juce::SpinLock::ScopedLockType lock (clipLock);
        clipL.swap (left); clipR.swap (right);
    }
    clipLength.store (length);
    clipStartSeconds.store (sliceSongSeconds - total);
    clipOn.store (current.on && slicePlaced);
    if (! slicePlaced)
        return juce::String (hits) + (hits == 1 ? " repeat" : " repeats") + " over " + juce::String (total, 2) + " seconds. The song was not playing when this was captured, so it has no place in the song yet: "
               "it can be heard with Hear it, and to put it in the song, capture the phrase again with the song playing.";
    return juce::String (hits) + (hits == 1 ? " repeat" : " repeats") + " over " + juce::String (total, 2) + " seconds, ending where the sound begins at "
         + juce::String (sliceSongSeconds, 2) + " s into the song." + note + (current.on ? "" : " The stutter is switched off.");
}

void Stutter::clear()
{
    clipOn.store (false);
    auditionAt.store (-1);
    { const juce::SpinLock::ScopedLockType lock (clipLock); clipL.clear(); clipR.clear(); }
    clipLength.store (0);
    if (mode.load() == Idle) capturedSamples.store (0);
    found.clear(); sliceAudio.clear(); slice = {}; slicePlaced = false;
    current.on = false;
}

juce::MemoryBlock Stutter::toState() const
{
    juce::MemoryBlock block;
    if (sliceAudio.empty()) return block;
    juce::MemoryOutputStream out (block, false);
    out.writeInt (1);                                            // the layout of what follows
    out.writeBool (current.on); out.writeInt (current.repeats); out.writeFloat (current.stepBeats); out.writeFloat (current.gate);
    out.writeFloat (current.fadeIn); out.writeFloat (current.speedUp); out.writeFloat (current.pitchRise); out.writeFloat (current.spread);
    out.writeBool (current.reverse); out.writeFloat (current.levelDb);
    out.writeDouble (sliceSongSeconds); out.writeDouble (fs); out.writeBool (slicePlaced);
    out.writeInt ((int) sliceAudio.size());
    for (const float v : sliceAudio) out.writeShort ((short) juce::roundToInt (juce::jlimit (-1.0f, 1.0f, v) * 32767.0f));
    out.flush();
    return block;
}

void Stutter::fromState (const void* data, size_t size, double bpm)
{
    clear();
    if (data == nullptr || size < 64) return;
    juce::MemoryInputStream in (data, size, false);
    if (in.readInt() != 1) return;
    StutterSettings s;
    s.on = in.readBool(); s.repeats = in.readInt(); s.stepBeats = in.readFloat(); s.gate = in.readFloat();
    s.fadeIn = in.readFloat(); s.speedUp = in.readFloat(); s.pitchRise = in.readFloat(); s.spread = in.readFloat();
    s.reverse = in.readBool(); s.levelDb = in.readFloat();
    const double song = in.readDouble(), savedFs = in.readDouble();
    const bool placed = in.readBool();
    const int count = in.readInt();
    if (count < 16 || savedFs < 8000.0 || (juce::int64) count * 2 > in.getNumBytesRemaining()) return;
    std::vector<float> saved ((size_t) count);
    for (auto& v : saved) v = (float) in.readShort() / 32767.0f;
    const double ratio = savedFs / fs;                           // a song reopened at another sample rate
    const int length = juce::jmin ((int) (kMaxSliceSeconds * fs), (int) ((count - 1) / ratio));
    sliceAudio.resize ((size_t) juce::jmax (0, length));
    for (int i = 0; i < length; ++i)
    {
        const double p = i * ratio; const int i0 = (int) p; const float f = (float) (p - i0);
        sliceAudio[(size_t) i] = saved[(size_t) i0] * (1.0f - f) + saved[(size_t) juce::jmin (count - 1, i0 + 1)] * f;
    }
    sliceSongSeconds = song;
    slicePlaced = placed;
    slice = { 0.0, (double) length / fs };
    build (s, bpm);
}
}
