#pragma once
#include <juce_gui_extra/juce_gui_extra.h>
#include "Bridge.h"

// MU 2.0: the web interface, hosted in the plugin window.
//
// A web view (WebKit on a Mac, WebView2 on Windows) shows a page that is packed inside the plugin: nothing is
// fetched from the internet and no page outside the pack can be opened. The page talks to the engine only
// through mu2::Bridge. If the computer cannot show it, isAvailable() says why and the old interface stays.
namespace mu2
{
// sent to the page just before the engine stops talking to it (window hidden) and when it starts again
inline const juce::Identifier kPauseEvent { "mu:pause" };
// sent once, after the page's first hello: how long the window took to become usable
inline const juce::Identifier kOpenedEvent { "mu:opened" };

class WebEditor : public juce::Component
{
public:
    explicit WebEditor (mu::MUProcessor&);
    ~WebEditor() override;

    static bool isAvailable (juce::String* whyNot = nullptr);
    static int packedFileCount();                 // how many files the packed interface holds (0: this build has none)

    void tick (double dtSeconds);                 // from the editor's timer
    void resized() override;
    void paint (juce::Graphics& g) override { g.fillAll (juce::Colour (0xff0b0b0c)); }      // what shows for the moment before the page does
    Bridge& getBridge() { return *bridge; }
    void runScript (const juce::String& javascript);     // for the web check: run something in the page
    int hellosSeen() const { return hellos; }
    bool hasPageSaidHello() const { return hellos > 0; }

private:
   #if JUCE_WEB_BROWSER
    class Browser;
    std::unique_ptr<Browser> browser;
   #endif
    std::unique_ptr<Bridge> bridge;
    bool wasShowing = false;
    int hellos = 0;
    double createdAt = 0.0;
    JUCE_DECLARE_WEAK_REFERENCEABLE (WebEditor)
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (WebEditor)
};
}
