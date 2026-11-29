#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginProcessor.h"
#include "ui/MULookAndFeel.h"
#include "ui/HeaderBar.h"
#include "ui/MeterRail.h"
#include "ui/InfoBar.h"
#include "ui/MixPage.h"
#include "ui/EQPage.h"
#include "ui/DynamicsPage.h"
#include "ui/TonePage.h"
#include "ui/TunePage.h"
#include "ui/FXPage.h"
#include "ui/MasterPage.h"
#include "ui/LearnPage.h"
#include "ui/BrainPage.h"
#include "ui/SettingsPanel.h"
#include "ui2/WebEditor.h"

namespace mu
{
class MUEditor : public juce::AudioProcessorEditor,
                 private juce::Timer
{
public:
    explicit MUEditor (MUProcessor&);
    ~MUEditor() override;
    void paint (juce::Graphics&) override;
    void resized() override;
    LearnPage& getLearnPage() { return learnPage; }       // so the preview harness can open a lesson
    // MU 2.0: the web interface replaces everything in the window while it is on; the classic one is still here
    // underneath and comes back at once. Which one opens is remembered per computer.
    void setInterface (bool useWeb);
    bool isWebInterface() const { return web != nullptr; }
    mu2::WebEditor* getWebEditor() { return web.get(); }

private:
    void timerCallback() override;
    void showTab (int t);
    juce::Component* page (int t);

    MUProcessor& proc;
    MULookAndFeel lnf;
    juce::Component root;              // everything is laid out at the design size and scaled as one piece
    std::function<void (const juce::String&)> status;
    HeaderBar header;
    MeterRail rail;
    InfoBar info;
    MixPage mixPage;
    EQPage eqPage;
    DynamicsPage dynamicsPage;
    TonePage tonePage;
    TunePage tunePage;
    FXPage fxPage;
    MasterPage masterPage;
    LearnPage learnPage;
    BrainPage brainPage;
    SettingsPanel settings;
    std::unique_ptr<mu2::WebEditor> web;
    int tab = 0;
    float pageAnim = 1.0f, slideFrom = 0.0f;
    double lastTick = 0.0;
    static constexpr int kBaseW = 1180, kBaseH = 720;
};
}
