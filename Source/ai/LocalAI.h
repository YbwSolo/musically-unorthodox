#pragma once
#include <juce_core/juce_core.h>
#include <utility>
#include <vector>
#include <juce_events/juce_events.h>
#include "../state/LocalSettings.h"

namespace mu
{
// What the release feed says about the built-in tutor: a small helper program and the language model it runs.
struct TutorModel
{
    juce::String id, name, url, sha256;                 // id is "light" or "smart"
    juce::int64 bytes = 0;
    int minMemoryGb = 0;                                // how much memory the computer needs for this one
    bool appleSilicon = false;                          // true: only offered on Apple-silicon Macs
};

struct TutorPack
{
    juce::String version, file, sha256;                 // helper: a zip published next to latest.json
    std::vector<TutorModel> models;                     // lightest first
    juce::String modelName, modelUrl, modelSha256;      // the model chosen for this computer: one large file
    juce::int64 modelBytes = 0;
};

// Optional tutor that answers questions in plain language, using an AI model that runs on this computer.
// Nothing leaves the machine and nothing costs money. Two ways to get a model, tried in this order:
//   1. the built-in tutor: one button downloads a helper program and a model, and the plugin starts it when asked
//   2. Ollama, if the person already has it running
// One per process, shared by every instance of the plugin.
class LocalAI : private juce::Thread
{
public:
    enum class Setup { Unsupported, NotInstalled, Downloading, Ready, Failed };

    struct Status
    {
        bool available = false, busy = false, builtIn = false;
        juce::String model, answer, error;
        int answerId = 0;         // goes up each time a new answer or error arrives
        int answerFor = 0;        // the conversation number the last answer belongs to
        Setup setup = Setup::NotInstalled;
        float progress = 0.0f;
        juce::String setupMessage;
        bool upgradeAvailable = false;      // the feed offers a different model or a newer helper than the one installed
        juce::String upgradeName;
        juce::int64 upgradeBytes = 0;
        juce::String offerName;             // the model this computer would download, once the feed has been read
        juce::int64 offerBytes = 0;
        juce::String otherId, otherName;    // the other model on offer, if there is one ("light" or "smart")
        // every model the feed offers, lightest first, with what this computer makes of each
        struct Choice { juce::String id, name; juce::int64 bytes = 0; int minMemoryGb = 0; bool appleSilicon = false, fits = true, chosen = false; };
        std::vector<Choice> choices;
    };

    LocalAI();
    ~LocalAI() override;
    void refresh();                                                        // look for the built-in tutor, then Ollama
    // conversation: any number that identifies who is asking. Follow-up questions from the same asker within
    // ten minutes are sent together with the last two questions and answers, so "why?" makes sense.
    // schema: a JSON schema, as text. When given, the model is held to it as it writes (the helper and Ollama both
    // do this while generating, so the answer cannot be anything but JSON of that shape) and the answer is handed
    // back exactly as written, without the tidying a spoken answer gets. Returns false if the tutor is busy.
    bool ask (const juce::String& systemPrompt, const juce::String& question, int conversation = 0, const juce::String& schema = {});
    void forgetConversation();
    void installBuiltIn();                                                 // download the helper and the model
    void installModel (const juce::String& id);                            // the same, for one particular model ("light" or "smart")
    void cancelInstall();
    void removeBuiltIn();
    void preferModel (const juce::String& id);                             // "light", "smart", or empty for automatic
    Status getStatus() const;

    // Pure helpers, covered by the tests.
    static juce::String chooseModel (const juce::StringArray& installed, const juce::String& preferred);
    using Earlier = std::vector<std::pair<juce::String, juce::String>>;       // question, answer
    static juce::String buildRequest (const juce::String& model, const juce::String& systemPrompt, const juce::String& question, const Earlier& earlier = {}, const juce::String& schema = {});
    static juce::String buildChatRequest (const juce::String& systemPrompt, const juce::String& question, const Earlier& earlier = {}, const juce::String& schema = {});
    static juce::String parseAnswer (const juce::String& json, bool exactlyAsWritten = false);
    static bool parseTutorFeed (const juce::String& json, TutorPack& out, bool anyModelHost = false);
    // Which model suits a computer: the preferred one if it is on offer, otherwise the smartest one it can run.
    static int pickModel (const std::vector<TutorModel>& models, const juce::String& preferredId, bool appleSilicon, int memoryGb);
    static juce::String sha256Of (const juce::File& f);

    // Test hooks.
    void setAddressForTesting (const juce::String& a) { address = a; }
    void configureForTesting (const juce::String& feedBaseUrl, const juce::File& folder, const juce::String& extraHelperArgs = {});

private:
    enum Job { None = 0, Detect, Ask, Install };
    void run() override;
    void detect();
    void doAsk();
    void doInstall();
    void setSetup (Setup s, const juce::String& message, float progress = 0.0f);
    bool fetch (const juce::String& url, const juce::File& target, juce::int64 expectedBytes, float from, float to, const juce::String& label, juce::String& error);
    bool unpack (const juce::File& zip, const juce::File& into);
    bool ensureServer (juce::String& error);
    bool startServer (int port, bool cpuOnly);
    void stopServer();
    juce::StringArray candidateFolders() const;
    juce::File installFolder() const;
    struct Installed { juce::File helper, model; juce::String modelName, version; };
    bool findInstalled (Installed& out) const;
    void readOffer (const Installed* have);
    void choose (TutorPack& pack) const;

    mutable juce::CriticalSection lock;
    Status status;
    juce::String address { "http://127.0.0.1:11434" }, pendingSystem, pendingQuestion, pendingSchema;
    juce::String feedBase, extraArgs;
    juce::File testFolder;
    bool testing = false;
    std::atomic<int> job { None };
    std::atomic<bool> installNext { false };      // an install was asked for while another job was running

    juce::ChildProcess server;       // the helper, when this process started it
    int serverPort = 0;
    juce::File helperPath, modelPath;
    Earlier history;
    int historyOwner = 0;
    juce::int64 historyTime = 0, lastUpgradeCheck = 0;
    juce::SharedResourcePointer<LocalSettings> settings;
};
}
