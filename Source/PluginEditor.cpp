#include "PluginEditor.h"
#include "ui/Theme.h"

namespace mu
{
MUEditor::MUEditor (MUProcessor& p)
    : AudioProcessorEditor (p), proc (p),
      status ([this] (const juce::String& s) { info.setStatus (s); }),
      header (p), rail (p), info (p),
      mixPage (p, status), eqPage (p, status), dynamicsPage (p, status), tonePage (p, status), tunePage (p, status), fxPage (p, status), masterPage (p, status),
      learnPage (p, status, [this] (int t) { showTab (t); }),
      brainPage (p, status),
      settings (p)
{
    setLookAndFeel (&lnf);
    addAndMakeVisible (root);
    for (auto* c : std::initializer_list<juce::Component*> { &mixPage, &eqPage, &dynamicsPage, &tonePage, &tunePage, &fxPage, &masterPage, &learnPage, &brainPage }) root.addChildComponent (c);
    root.addAndMakeVisible (header);
    root.addAndMakeVisible (rail);
    root.addAndMakeVisible (info);
    root.addChildComponent (settings);

    // design-size layout, done once
    {
        auto r = juce::Rectangle<int> (0, 0, kBaseW, kBaseH);
        root.setBounds (r);
        header.setBounds (r.removeFromTop (58));
        info.setBounds (r.removeFromBottom (46));
        rail.setBounds (r.removeFromRight (78));
        for (int i = 0; i < HeaderBar::NumTabs; ++i) page (i)->setBounds (r);
        settings.setBounds (0, 0, kBaseW, kBaseH);
    }

    header.onTabChanged = [this] (int t) { showTab (t); };
    header.onStatus = status;
    header.onSettings = [this] { settings.refresh(); settings.setVisible (true); settings.toFront (false); };
    settings.onClose = [this] { settings.setVisible (false); };
    settings.setNewInterfaceOffered (mu2::WebEditor::isAvailable());
    settings.onTryNewInterface = [this] { settings.setVisible (false); setInterface (true); };
    settings.onScaleChanged = [this] (float s) { setSize (juce::roundToInt ((float) kBaseW * s), juce::roundToInt ((float) kBaseH * s)); };
    sendLookAndFeelChange();   // children were built before the look-and-feel was set

    setResizable (true, true);
    getConstrainer()->setFixedAspectRatio ((double) kBaseW / (double) kBaseH);
    setResizeLimits (kBaseW * 3 / 4, kBaseH * 3 / 4, kBaseW * 2, kBaseH * 2);
    static const float scales[] = { 0.85f, 1.0f, 1.25f };
    const float scale = scales[juce::jlimit (0, 2, (int) proc.apvts.state.getProperty ("uiSize", 1))];
    setSize (juce::roundToInt ((float) kBaseW * scale), juce::roundToInt ((float) kBaseH * scale));

    showTab (proc.getCurrentTab());
    pageAnim = 1.0f;
    page (tab)->setAlpha (1.0f);
    proc.editorOpened();
    proc.getUpdater().autoCheck();
    proc.getAI().refresh();
    lastTick = juce::Time::getMillisecondCounterHiRes();
    startTimerHz (60);

    // A preview build opens in the 2.0 interface unless this computer was switched back; a release build never
    // does unless it was asked to. MU_UI2=classic or web overrides both (for the tests).
    {
       #if MU_PREVIEW
        const char* fallback = "web";
       #else
        const char* fallback = "classic";
       #endif
        auto wanted = proc.getSettings().get ("ui2.interface", fallback);
        const auto forced = juce::SystemStats::getEnvironmentVariable ("MU_UI2", {});
        if (forced.isNotEmpty()) wanted = forced;
        if (wanted == "web" && mu2::WebEditor::isAvailable()) setInterface (true);
    }
}

MUEditor::~MUEditor()
{
    stopTimer();
    web.reset();
    proc.editorClosed();
    proc.setListenMode (Listen::Normal);
    proc.setSoloBand (-1);
    setLookAndFeel (nullptr);
}

juce::Component* MUEditor::page (int t)
{
    switch (t)
    {
        case HeaderBar::Mix:      return &mixPage;
        case HeaderBar::EQ:       return &eqPage;
        case HeaderBar::Dynamics: return &dynamicsPage;
        case HeaderBar::Tone:     return &tonePage;
        case HeaderBar::Tune:     return &tunePage;
        case HeaderBar::FX:       return &fxPage;
        case HeaderBar::Master:   return &masterPage;
        case HeaderBar::Brain:    return &brainPage;
        default:                  return &learnPage;
    }
}

void MUEditor::showTab (int t)
{
    const int previous = tab;
    tab = juce::jlimit (0, HeaderBar::NumTabs - 1, t);
    slideFrom = tab > previous ? 36.0f : tab < previous ? -36.0f : 0.0f;      // the new page arrives from the side its tab is on
    for (int i = 0; i < HeaderBar::NumTabs; ++i) page (i)->setVisible (i == tab);
    proc.setCurrentTab (tab);
    header.setTab (tab);
    pageAnim = 0.0f;
    page (tab)->setAlpha (0.0f);
}

void MUEditor::setInterface (bool useWeb)
{
    if (useWeb == (web != nullptr)) return;
    if (useWeb)
    {
        juce::String why;
        if (! mu2::WebEditor::isAvailable (&why)) { info.setStatus (why); return; }
        proc.setListenMode (Listen::Normal);
        proc.setSoloBand (-1);
        web = std::make_unique<mu2::WebEditor> (proc);
        // the page asks from inside one of its own messages, so the switch waits until that message has returned
        web->getBridge().onClassicRequested = [safe = juce::Component::SafePointer<MUEditor> (this)]
        {
            juce::MessageManager::callAsync ([safe] { if (safe != nullptr) safe->setInterface (false); });
        };
        web->getBridge().onSizeRequested = [safe = juce::Component::SafePointer<MUEditor> (this)] (int size)
        {
            juce::MessageManager::callAsync ([safe, size]
            {
                if (safe == nullptr) return;
                static const float scales[] = { 0.85f, 1.0f, 1.25f };
                safe->proc.apvts.state.setProperty ("uiSize", size, nullptr);       // the same setting the classic interface's size switch keeps
                safe->setSize (juce::roundToInt ((float) kBaseW * scales[size]), juce::roundToInt ((float) kBaseH * scales[size]));
            });
        };
        addAndMakeVisible (*web);
        web->setBounds (getLocalBounds());
        root.setVisible (false);
    }
    else
    {
        web.reset();
        root.setVisible (true);
        lastTick = juce::Time::getMillisecondCounterHiRes();
    }
    if (juce::SystemStats::getEnvironmentVariable ("MU_UI2", {}).isEmpty())
        proc.getSettings().set ("ui2.interface", useWeb ? "web" : "classic");
}

void MUEditor::timerCallback()
{
    const double now = juce::Time::getMillisecondCounterHiRes();
    const float dt = (float) juce::jlimit (0.001, 0.1, (now - lastTick) * 0.001);
    lastTick = now;
    if (web != nullptr) { web->tick ((double) dt); return; }      // the classic pages are hidden: nothing of theirs is drawn or ticked

    header.tick (dt);
    rail.tick (dt);
    info.tick (dt, root, tab);
    if (pageAnim < 1.0f)
    {
        // a new page settles into place rather than snapping
        pageAnim = juce::jmin (1.0f, pageAnim + dt * 7.0f);
        const float eased = 1.0f - (1.0f - pageAnim) * (1.0f - pageAnim);
        page (tab)->setAlpha (eased);
        page (tab)->setTransform (juce::AffineTransform::translation ((1.0f - eased) * slideFrom, 0.0f));
    }
    switch (tab)
    {
        case HeaderBar::Mix:      mixPage.tick (dt); break;
        case HeaderBar::EQ:       eqPage.tick (dt); break;
        case HeaderBar::Dynamics: dynamicsPage.tick (dt); break;
        case HeaderBar::Tone:     tonePage.tick (dt); break;
        case HeaderBar::Tune:     tunePage.tick (dt); break;
        case HeaderBar::FX:       fxPage.tick (dt); break;
        case HeaderBar::Master:   masterPage.tick (dt); break;
        case HeaderBar::Brain:    brainPage.tick (dt); break;
        default:                  learnPage.tick (dt); break;
    }
    if (settings.isVisible()) settings.refresh();
}

void MUEditor::paint (juce::Graphics& g) { g.fillAll (theme::black); }

void MUEditor::resized()
{
    const float scale = juce::jmin ((float) getWidth() / (float) kBaseW, (float) getHeight() / (float) kBaseH);
    root.setTransform (juce::AffineTransform::scale (scale));
    if (web != nullptr) web->setBounds (getLocalBounds());
}
}
