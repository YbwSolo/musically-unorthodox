#include "WebEditor.h"
#include "../PluginProcessor.h"
#if MU_HAS_UI2_PACK
 #include "MU2WebData.h"
#endif

namespace mu2
{
namespace
{
// The packed interface: one zip made from ui2/dist when the plugin is built. MU_UI2_DIR (a folder holding a
// built interface) replaces it, which is how the interface is worked on without rebuilding the plugin.
struct Pack
{
    Pack()
    {
        devDir = juce::SystemStats::getEnvironmentVariable ("MU_UI2_DIR", {});
       #if MU_HAS_UI2_PACK
        stream = std::make_unique<juce::MemoryInputStream> (MU2WebData::mu2_ui_zip, (size_t) MU2WebData::mu2_ui_zipSize, false);
        zip = std::make_unique<juce::ZipFile> (*stream);
        for (int i = 0; i < zip->getNumEntries(); ++i)
        {
            auto name = zip->getEntry (i)->filename.replaceCharacter ('\\', '/');
            while (name.startsWith ("./")) name = name.substring (2);
            if (name.isNotEmpty() && ! name.endsWithChar ('/')) index[name] = i;
        }
       #endif
    }

    int count() const
    {
        if (devDir.isNotEmpty()) return juce::File (devDir).getChildFile ("index.html").existsAsFile() ? 1 : 0;
        return (int) index.size();
    }

    static juce::String mime (const juce::String& path)
    {
        const auto ext = path.fromLastOccurrenceOf (".", false, false).toLowerCase();
        if (ext == "html") return "text/html";
        if (ext == "js" || ext == "mjs") return "text/javascript";
        if (ext == "css") return "text/css";
        if (ext == "json") return "application/json";
        if (ext == "glb") return "model/gltf-binary";
        if (ext == "png") return "image/png";
        if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
        if (ext == "svg") return "image/svg+xml";
        if (ext == "ttf") return "font/ttf";
        if (ext == "woff2") return "font/woff2";
        if (ext == "wasm") return "application/wasm";
        return "application/octet-stream";
    }

    std::optional<juce::WebBrowserComponent::Resource> get (const juce::String& url)
    {
        auto path = url.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);
        while (path.startsWithChar ('/')) path = path.substring (1);
        if (path.isEmpty()) path = "index.html";
        if (path.contains ("..")) return std::nullopt;

        juce::MemoryBlock data;
        if (devDir.isNotEmpty())
        {
            const auto file = juce::File (devDir).getChildFile (path);
            if (! file.existsAsFile() || ! file.loadFileAsData (data)) return std::nullopt;
        }
        else
        {
            const auto it = index.find (path);
            if (it == index.end() || zip == nullptr) return std::nullopt;
            std::unique_ptr<juce::InputStream> in (zip->createStreamForEntry (it->second));
            if (in == nullptr) return std::nullopt;
            in->readIntoMemoryBlock (data);
        }
        juce::WebBrowserComponent::Resource r;
        r.data.resize (data.getSize());
        std::memcpy (r.data.data(), data.getData(), data.getSize());
        r.mimeType = mime (path);
        return r;
    }

    juce::String devDir;
    std::unique_ptr<juce::MemoryInputStream> stream;
    std::unique_ptr<juce::ZipFile> zip;
    std::map<juce::String, int> index;
};

// WebView2 keeps a profile on disk. A plugin sits somewhere it may not write (and so does the program hosting
// it), so the profile goes in the person's own application-data folder, beside the plugin's settings.
juce::File webViewDataFolder()
{
    return juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory).getChildFile ("Musically Unorthodox").getChildFile ("WebView2");
}

#if JUCE_WEB_BROWSER
juce::WebBrowserComponent::Options baseOptions (const juce::File& dataFolder)
{
    return juce::WebBrowserComponent::Options()
        .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
        .withWinWebView2Options (juce::WebBrowserComponent::Options::WinWebView2()
                                     // a plugin lives where it may not write; WebView2 needs a folder it can
                                     .withUserDataFolder (dataFolder)
                                     .withStatusBarDisabled()
                                     .withBackgroundColour (juce::Colour (0xff0b0b0c)))
        .withNativeIntegrationEnabled()
        .withKeepPageLoadedWhenBrowserIsHidden();
}
#endif
}

int WebEditor::packedFileCount() { return Pack().count(); }

bool WebEditor::isAvailable (juce::String* whyNot)
{
    auto no = [whyNot] (const char* why) { if (whyNot != nullptr) *whyNot = why; return false; };
   #if JUCE_WEB_BROWSER
    static const bool packed = packedFileCount() > 0;
    if (! packed) return no ("This build was made without the 2.0 interface.");
   #if JUCE_WINDOWS
    // Windows shows the page with Edge WebView2, which is part of Windows 11 and of an up-to-date Windows 10 but
    // can be missing. Asked once: the answer cannot change while the program runs. (On a Mac the system's own
    // WebKit is always there, and JUCE answers "unsupported" to a WebView2 request there, so it is not asked.)
    static const bool hasWebView2 = juce::WebBrowserComponent::areOptionsSupported (baseOptions (webViewDataFolder()));
    if (! hasWebView2)
        return no ("The 2.0 interface needs Microsoft Edge WebView2, which this computer does not have. The classic interface is shown instead.");
   #endif
    return true;
   #else
    return no ("This build was made without a web view.");
   #endif
}

#if JUCE_WEB_BROWSER
class WebEditor::Browser : public juce::WebBrowserComponent
{
public:
    using juce::WebBrowserComponent::WebBrowserComponent;
    // only the packed interface (or the development folder) may ever be shown here
    bool pageAboutToLoad (const juce::String& url) override { return url.startsWith (getResourceProviderRoot()); }
    void newWindowAttemptingToLoad (const juce::String&) override {}
};
#endif

WebEditor::WebEditor (mu::MUProcessor& proc)
{
    createdAt = juce::Time::getMillisecondCounterHiRes();
    juce::WeakReference<WebEditor> weak (this);
    bridge = std::make_unique<Bridge> (proc, [weak] (const juce::Identifier& id, const juce::var& payload)
    {
        if (weak == nullptr) return;
       #if JUCE_WEB_BROWSER
        if (weak->browser != nullptr) weak->browser->emitEventIfBrowserIsVisible (id, payload);
        if (id == ev::hello && ++weak->hellos == 1 && weak->browser != nullptr)
        {
            auto* o = new juce::DynamicObject();
            o->setProperty ("ms", juce::roundToInt (juce::Time::getMillisecondCounterHiRes() - weak->createdAt));
            weak->browser->emitEventIfBrowserIsVisible (kOpenedEvent, juce::var (o));
        }
       #else
        if (id == ev::hello) ++weak->hellos;
        juce::ignoreUnused (payload);
       #endif
    });

   #if JUCE_WEB_BROWSER
    auto pack = std::make_shared<Pack>();
    browser = std::make_unique<Browser> (baseOptions (webViewDataFolder())
        .withResourceProvider ([pack] (const juce::String& url) { return pack->get (url); })
        .withEventListener (kCall, [weak] (juce::var message) { if (weak != nullptr) weak->bridge->handle (message); }));
    addAndMakeVisible (*browser);
    browser->goToURL (juce::WebBrowserComponent::getResourceProviderRoot());
   #endif
    setOpaque (true);
}

WebEditor::~WebEditor()
{
    bridge->endAllGestures();
   #if JUCE_WEB_BROWSER
    // Tell the page to fall silent before the web view goes. (JUCE before 8.0.5 could be called by a page's
    // late message after its web view was destroyed; this build needs 8.0.5 or later for that reason too.)
    if (browser != nullptr) browser->emitEventIfBrowserIsVisible (ev::bye, juce::var (new juce::DynamicObject()));
    browser.reset();
   #endif
}

void WebEditor::runScript (const juce::String& javascript)
{
   #if JUCE_WEB_BROWSER
    if (browser != nullptr) browser->evaluateJavascript (javascript);
   #else
    juce::ignoreUnused (javascript);
   #endif
}

void WebEditor::resized()
{
   #if JUCE_WEB_BROWSER
    if (browser != nullptr) browser->setBounds (getLocalBounds());
   #endif
}

void WebEditor::tick (double dt)
{
    // A hidden or minimised window gets nothing: the engine stops sending and the page is told to stop drawing.
    bool showing = isShowing();
    if (auto* peer = getPeer()) showing = showing && ! peer->isMinimised();
    if (showing != wasShowing)
    {
        wasShowing = showing;
       #if JUCE_WEB_BROWSER
        auto* o = new juce::DynamicObject();
        o->setProperty ("on", ! showing);
        if (browser != nullptr) browser->emitEventIfBrowserIsVisible (kPauseEvent, juce::var (o));
       #endif
        bridge->setPaused (! showing);
    }
    bridge->tick (dt);
}
}
