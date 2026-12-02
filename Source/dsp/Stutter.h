#pragma once
#include <juce_audio_basics/juce_audio_basics.h>
#include <atomic>
#include <vector>

// Smart Stutter, first stage: capture a phrase as it leaves the chain, find where its sounds begin, and build a run
// of repeats of one of them that leads into the original, in time with the song.
//
// The phrase is captured where it sits in the song. The repeats are built once, off the audio thread, into a clip
// that ends exactly where the chosen sound begins; from then on, every time the song plays through that place the
// clip is added to the track's output just before the real word arrives. Nothing in the DAW is cut or moved.
//
// Audio thread: process(). Everything else is the message thread. The capture is only read once the audio thread
// has said it has stopped writing it, and a finished clip is handed over by swapping it in under a lock the audio
// thread only ever tries (it skips one block rather than wait).
namespace mu
{
struct StutterSettings
{
    bool on = false;
    int repeats = 4;             // how many steps the run lasts before the original (1 to 16); one repeat in each unless speeding up
    float stepBeats = 0.25f;     // the length of one step in beats: 0.25 is a sixteenth note
    float gate = 0.85f;          // how much of each step sounds (0.2 to 1)
    float fadeIn = 0.6f;         // 0 every repeat at full level; 1 the first one nearly silent, growing to full
    float speedUp = 0.0f;        // 0 even; 1 the later steps hold two repeats, then four: a roll, in the same time
    float pitchRise = 0.0f;      // semitones the first repeat starts away from the original: the run glides home
    float spread = 0.0f;         // 0 centre; 1 the repeats alternate hard left and right
    bool reverse = false;        // the repeats play backwards; the original is untouched
    float levelDb = 0.0f;        // the level of the whole run
};

struct StutterSlice { double start = 0.0, length = 0.0; };          // seconds from the start of the capture

class Stutter
{
public:
    static constexpr double kMaxCaptureSeconds = 8.0;
    static constexpr double kMaxSliceSeconds = 1.5;

    void prepare (double sampleRate);

    /** audio thread: records while capturing, and adds the clip when the song is at its place */
    void process (juce::AudioBuffer<float>& buffer, bool playing, bool haveTime, double songSeconds) noexcept;

    // ---- message thread
    void startCapture();
    void stopCapture();
    /** call now and then: if the host is not running audio, a stopped capture is released after a moment anyway */
    void settle();
    bool isCapturing() const noexcept { return mode.load() == Capturing; }
    bool isBusy() const noexcept { return mode.load() != Idle; }
    /** true once a capture has been stopped and the audio thread has let go of it */
    bool hasCapture() const noexcept { return mode.load() == Idle && capturedSamples.load() > 0; }
    double capturedSeconds() const noexcept { return fs > 0.0 ? (double) capturedSamples.load() / fs : 0.0; }
    double captureSongStart() const noexcept { return captureStartSeconds.load(); }
    bool captureWasPlaying() const noexcept { return capturedWhilePlaying.load(); }

    std::vector<float> overview (int points) const;                  // the loudest sample in each of `points` stretches
    const std::vector<StutterSlice>& slices() const noexcept { return found; }
    void detect();                                                   // finds where sounds begin in the capture
    void chooseSlice (double startSeconds, double lengthSeconds);    // by hand, or one of the found ones
    StutterSlice chosen() const noexcept { return slice; }
    bool hasSlice() const noexcept { return ! sliceAudio.empty(); }
    /** false when the phrase was captured with the song stopped: the run can be heard, but has no place in the song */
    bool isPlaced() const noexcept { return slicePlaced; }
    double sliceSongStart() const noexcept { return sliceSongSeconds; }
    double builtAtBpm() const noexcept { return builtBpm; }
    /** how many repeats the run that was built has in it (more than its steps when it speeds up) */
    int runHits() const noexcept { return builtHits; }

    /** builds the run of repeats for the chosen slice at this tempo. Returns what it did, or why it could not. */
    juce::String build (const StutterSettings&, double bpm);
    const StutterSettings& settings() const noexcept { return current; }
    double clipSongStart() const noexcept { return clipStartSeconds.load(); }
    double clipSeconds() const noexcept { return fs > 0.0 ? (double) clipLength.load() / fs : 0.0; }
    /** plays the run once, now, whatever the song is doing */
    void audition() noexcept { auditionAt.store (0); }
    void clear();

    // ---- the saved song: the chosen slice (16-bit mono), where it sits in the song, and the settings
    juce::MemoryBlock toState() const;                               // empty when there is nothing to keep
    void fromState (const void* data, size_t size, double bpm);

    // for the tests
    const std::vector<float>& captured() const noexcept { return capture; }
    const std::vector<float>& clipLeft() const noexcept { return clipL; }
    const std::vector<float>& clipRight() const noexcept { return clipR; }
    void setCaptureForTest (const std::vector<float>& mono, double songStartSeconds);

private:
    enum Mode { Idle = 0, Capturing, Stopping };
    double fs = 48000.0;
    std::atomic<int> mode { Idle };
    std::vector<float> capture;                       // mono, as it left the chain
    std::atomic<int> capturedSamples { 0 };
    std::atomic<double> captureStartSeconds { 0.0 };
    std::atomic<bool> capturedWhilePlaying { false }, captureStartKnown { false };

    std::vector<StutterSlice> found;
    StutterSlice slice;
    std::vector<float> sliceAudio;                    // the chosen slice, kept so the run can be rebuilt after a reload
    double sliceSongSeconds = 0.0;                    // where the chosen slice begins in the song
    bool slicePlaced = false;
    double builtBpm = 0.0;
    int builtHits = 0;
    StutterSettings current;

    juce::SpinLock clipLock;
    std::vector<float> clipL, clipR;
    std::atomic<int> clipLength { 0 };
    std::atomic<double> clipStartSeconds { 0.0 };
    std::atomic<bool> clipOn { false };
    std::atomic<int> auditionAt { -1 };
    juce::uint32 stoppedAt = 0;
};
}
