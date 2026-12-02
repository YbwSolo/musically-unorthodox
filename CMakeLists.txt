cmake_minimum_required(VERSION 3.22)

# Version is <base>.<build number>. CI passes its run number as the build, so every release has a higher
# plugin version than the last one: hosts re-scan it and the in-plugin updater can tell which is newer.
set(MU_VERSION_BASE "2.0")
# MU 2.0 preview: a build that installs beside the released plugin under its own name and codes, so both can be
# open in one session and a preview can never replace what students use.
option(MU_PREVIEW "Build the MU 2.0 preview (own name, plugin codes and version line)" OFF)
set(MU_TUTOR_BASE_URL "${MU_UPDATE_BASE_URL}")
if(MU_PREVIEW)
    set(MU_VERSION_BASE "2.0")
    # a preview updates itself from its own feed: one pre-release whose files are replaced by every preview build
    set(MU_UPDATE_BASE_URL "https://github.com/YbwSolo/musically-unorthodox/releases/download/mu2-preview-latest")
endif()
set(MU_BUILD_NUMBER "0" CACHE STRING "Build number (CI run number); 0 for local builds")
set(MU_UPDATE_BASE_URL "https://github.com/YbwSolo/musically-unorthodox/releases/latest/download" CACHE STRING "Where the plugin looks for latest.json")
project(MusicallyUnorthodox VERSION ${MU_VERSION_BASE}.${MU_BUILD_NUMBER} LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "")
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")

option(MU_BUILD_TESTS "Build the DSP test runner" ON)
option(MU_LTO "Link-time optimisation (slower builds, faster plugin)" ON)
option(MU_COPY_AFTER_BUILD "Copy the built plugin into the system plugin folders" ON)
option(MU_REQUIRE_UI2 "Fail the build if the 2.0 web interface has not been built (ui2/dist)" OFF)
if(MU_PREVIEW)
    set(MU_PRODUCT_NAME "MU 2 Preview")
    set(MU_PLUGIN_CODE Mux2)
    set(MU_BUNDLE_ID "com.musicallyunorthodox.mu2preview")
    set(MU_PREVIEW_DEF 1)
else()
    set(MU_PRODUCT_NAME "Musically Unorthodox")
    set(MU_PLUGIN_CODE Muxa)
    set(MU_BUNDLE_ID "com.musicallyunorthodox.mixassistant")
    set(MU_PREVIEW_DEF 0)
endif()

# JUCE: use a local checkout if JUCE_DIR is given, otherwise fetch it.
if(DEFINED JUCE_DIR AND EXISTS "${JUCE_DIR}/CMakeLists.txt")
    add_subdirectory("${JUCE_DIR}" "${CMAKE_BINARY_DIR}/JUCE")
else()
    include(FetchContent)
    FetchContent_Declare(JUCE
        GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
        GIT_TAG 8.0.5
        GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(JUCE)
endif()

file(GLOB MU_ICONS CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/Assets/icons/*.svg")

juce_add_binary_data(MUAssets SOURCES
    Assets/mu_logo.png
    ${MU_ICONS}
    Assets/fonts/Anton-Regular.ttf
    Assets/fonts/Inter-Regular.ttf
    Assets/fonts/Inter-SemiBold.ttf)

# MU 2.0: the web interface. It is built with npm into ui2/dist (see ui2/README.md); that folder is packed into
# one zip here and carried inside the plugin, so nothing is ever fetched from the internet.
set(MU_HAS_UI2_PACK 0)
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/ui2/dist/index.html")
    set(MU_UI2_ZIP "${CMAKE_BINARY_DIR}/mu2_ui.zip")
    file(GLOB_RECURSE MU_UI2_FILES CONFIGURE_DEPENDS RELATIVE "${CMAKE_CURRENT_SOURCE_DIR}/ui2/dist" "${CMAKE_CURRENT_SOURCE_DIR}/ui2/dist/*")
    execute_process(COMMAND ${CMAKE_COMMAND} -E tar cf "${MU_UI2_ZIP}" --format=zip -- ${MU_UI2_FILES}
                    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/ui2/dist" RESULT_VARIABLE MU_UI2_ZIP_RESULT)
    if(NOT MU_UI2_ZIP_RESULT EQUAL 0)
        message(FATAL_ERROR "Could not pack the 2.0 interface")
    endif()
    juce_add_binary_data(MU2Web HEADER_NAME MU2WebData.h NAMESPACE MU2WebData SOURCES "${MU_UI2_ZIP}")
    set(MU_HAS_UI2_PACK 1)
elseif(MU_REQUIRE_UI2)
    message(FATAL_ERROR "ui2/dist is missing: run 'npm ci && npm run build' in ui2 first")
else()
    message(STATUS "MU 2.0 interface not built (ui2/dist missing): this build has the classic interface only")
endif()

# MIDI in: Harmony can follow chords played on a keyboard. An Audio Unit effect is never sent MIDI by Logic (that
# takes a separate "MIDI-controlled effect" plugin), so it is only switched on where the format can use it.
if(WIN32)
    set(MU_MIDI_INPUT TRUE)
else()
    set(MU_MIDI_INPUT FALSE)
endif()

juce_add_plugin(MusicallyUnorthodox
    COMPANY_NAME "Musically Unorthodox"
    COMPANY_WEBSITE "https://musicallyunorthodox.com"
    BUNDLE_ID "${MU_BUNDLE_ID}"
    PLUGIN_MANUFACTURER_CODE Muno
    PLUGIN_CODE ${MU_PLUGIN_CODE}
    FORMATS AU VST3 Standalone
    PRODUCT_NAME "${MU_PRODUCT_NAME}"
    PLUGIN_NAME "${MU_PRODUCT_NAME}"
    NEEDS_WEB_BROWSER TRUE
    NEEDS_WEBVIEW2 TRUE
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT ${MU_MIDI_INPUT}
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS FALSE
    COPY_PLUGIN_AFTER_BUILD ${MU_COPY_AFTER_BUILD}
    AU_MAIN_TYPE kAudioUnitType_Effect
    VST3_CATEGORIES Fx Analyzer Dynamics EQ
    HARDENED_RUNTIME_ENABLED TRUE
    MICROPHONE_PERMISSION_ENABLED TRUE)

set(MU_DSP_SOURCES
    Source/dsp/LoudnessMeter.cpp
    Source/dsp/EQEngine.cpp
    Source/dsp/Compressor.cpp
    Source/dsp/Gate.cpp
    Source/dsp/DeEsser.cpp
    Source/dsp/Smoother.cpp
    Source/dsp/Saturator.cpp
    Source/dsp/Rider.cpp
    Source/dsp/StereoTool.cpp
    Source/dsp/Maximizer.cpp
    Source/dsp/VocalSpace.cpp
    Source/dsp/MultibandComp.cpp
    Source/dsp/Clipper.cpp
    Source/dsp/MasterProbe.cpp
    Source/dsp/RoleDetector.cpp
    Source/dsp/Pitch.cpp
    Source/dsp/Tuner.cpp
    Source/dsp/Doubler.cpp
    Source/dsp/Reverb.cpp
    Source/dsp/Echo.cpp
    Source/dsp/PitchFX.cpp
    Source/dsp/ColourFX.cpp
    Source/dsp/KeyFinder.cpp
    Source/dsp/TuneGraph.cpp
    Source/dsp/Stutter.cpp
    Source/analysis/ReverbAdvisor.cpp
    Source/analysis/TonalAnalysis.cpp
    Source/analysis/MasterEngine.cpp
    Source/session/BalanceEngine.cpp)

target_sources(MusicallyUnorthodox PRIVATE
    Source/PluginProcessor.cpp
    Source/PluginEditor.cpp
    Source/state/ParameterLayout.cpp
    Source/state/ChainPresets.cpp
    Source/state/ModulePresets.cpp
    Source/state/UserPresets.cpp
    Source/session/SessionBus.cpp
    Source/update/Updater.cpp
    Source/command/CommandCenter.cpp
    Source/assistant/Assistant.cpp
    Source/learn/PracticeBooth.cpp
    Source/ai/LocalAI.cpp
    Source/ai/TutorKnowledge.cpp
    Source/dsp/SpectrumAnalyzer.cpp
    ${MU_DSP_SOURCES}
    Source/ui/Theme.cpp
    Source/ui/Icons.cpp
    Source/ui/MULookAndFeel.cpp
    Source/ui/Widgets.cpp
    Source/ui/HelpText.cpp
    Source/ui/FXPage.cpp
    Source/ui/BrainPage.cpp
    Source/ui/TunePage.cpp
    Source/ui/HeaderBar.cpp
    Source/ui/MeterRail.cpp
    Source/ui/InfoBar.cpp
    Source/ui/MixPage.cpp
    Source/ui/EQPage.cpp
    Source/ui/DynamicsPage.cpp
    Source/ui/TonePage.cpp
    Source/ui/MasterPage.cpp
    Source/ui/MasterAssistant.cpp
    Source/ui/LearnPage.cpp
    Source/ui/learn/BeatScenes.cpp
    Source/ui/learn/BeatScenesNotes.cpp
    Source/ui/learn/BeatScenesPictures.cpp
    Source/ui/learn/BeatScenesPractice.cpp
    Source/learn/CoursePractice.cpp
    Source/learn/Course.cpp
    Source/learn/CourseTheory.cpp
    Source/learn/CourseBeat.cpp
    Source/learn/CourseDaw.cpp
    Source/learn/CourseMixing.cpp
    Source/ui/SettingsPanel.cpp
    Source/ui2/Bridge.cpp
    Source/ui2/WebEditor.cpp)

target_include_directories(MusicallyUnorthodox PRIVATE Source)

target_compile_definitions(MusicallyUnorthodox PUBLIC
    JUCE_WEB_BROWSER=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
    MU_PREVIEW=${MU_PREVIEW_DEF}
    MU_HAS_UI2_PACK=${MU_HAS_UI2_PACK}
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_DISPLAY_SPLASH_SCREEN=0
    JUCE_REPORT_APP_USAGE=0
    MU_VERSION_STRING="${PROJECT_VERSION}"
    MU_BUILD_NUMBER=${MU_BUILD_NUMBER}
    MU_UPDATE_BASE_URL="${MU_UPDATE_BASE_URL}"
    MU_TUTOR_BASE_URL="${MU_TUTOR_BASE_URL}")

target_link_libraries(MusicallyUnorthodox PRIVATE
    MUAssets
    juce::juce_audio_utils
    juce::juce_gui_extra
    juce::juce_dsp
    juce::juce_cryptography
    PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_warning_flags)
if(MU_HAS_UI2_PACK)
    target_link_libraries(MusicallyUnorthodox PRIVATE MU2Web)
endif()
if(MU_LTO)
    target_link_libraries(MusicallyUnorthodox PUBLIC juce::juce_recommended_lto_flags)
endif()

# The test programs that open real plugin instances build the JUCE modules again for themselves, so they need what
# the web view needs to compile: the WebKit headers on Linux, the WebView2 package on Windows.
function(mu_harness_web target)
    if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
        target_link_libraries(${target} PRIVATE juce::pkgconfig_JUCE_BROWSER_LINUX_DEPS)
        juce_link_with_embedded_linux_subprocess(${target})
    elseif(WIN32)
        target_link_libraries(${target} PRIVATE juce::juce_webview2)
    endif()
endfunction()

if(MU_BUILD_TESTS)
    add_executable(MUTests
        Source/tests/TestMain.cpp
        Source/learn/Course.cpp
        Source/learn/CourseTheory.cpp
        Source/learn/CourseBeat.cpp
        Source/learn/CourseDaw.cpp
        Source/learn/CourseMixing.cpp
        Source/learn/CoursePractice.cpp
        Source/dsp/SpectrumAnalyzer.cpp
        ${MU_DSP_SOURCES})
    target_include_directories(MUTests PRIVATE Source)
    target_compile_definitions(MUTests PRIVATE
        JUCE_STANDALONE_APPLICATION=1
        JUCE_WEB_BROWSER=0
        JUCE_USE_CURL=0
        JUCE_MODULE_AVAILABLE_juce_dsp=1)
    target_link_libraries(MUTests PRIVATE
        juce::juce_dsp
        juce::juce_audio_basics
        juce::juce_core
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)
endif()

if(MU_BUILD_TESTS)
    # Runs a raw recording through one tool so its output can be measured (and listened to) outside a host.
    add_executable(MUVoiceLab Source/tests/VoiceLab.cpp Source/dsp/SpectrumAnalyzer.cpp ${MU_DSP_SOURCES})
    target_include_directories(MUVoiceLab PRIVATE Source)
    target_compile_definitions(MUVoiceLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_MODULE_AVAILABLE_juce_dsp=1)
    target_link_libraries(MUVoiceLab PRIVATE juce::juce_dsp juce::juce_audio_basics juce::juce_core juce::juce_recommended_config_flags)

    # The Sound Lab: one processor at a time, any sample rate, for tools/soundlab/audit.py.
    add_executable(MUSoundLab Source/tests/SoundLab.cpp Source/dsp/SpectrumAnalyzer.cpp ${MU_DSP_SOURCES})
    target_include_directories(MUSoundLab PRIVATE Source)
    target_compile_definitions(MUSoundLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_MODULE_AVAILABLE_juce_dsp=1)
    target_link_libraries(MUSoundLab PRIVATE juce::juce_dsp juce::juce_audio_basics juce::juce_core juce::juce_recommended_config_flags)

    add_executable(MUTempoLab Source/tests/TempoLab.cpp)
    target_compile_definitions(MUTempoLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_USE_CURL=0 JUCE_WEB_BROWSER=0 JUCE_MODULE_AVAILABLE_juce_dsp=1)
    target_link_libraries(MUTempoLab PRIVATE juce::juce_dsp juce::juce_audio_basics juce::juce_core juce::juce_recommended_config_flags)
    # Optional: a folder holding an earlier version of a tool (OldCompressor.h/.cpp), to compare old against new.
    if(MU_LAB_OLD_DIR)
        target_sources(MUVoiceLab PRIVATE ${MU_LAB_OLD_DIR}/OldCompressor.cpp)
        target_include_directories(MUVoiceLab PRIVATE ${MU_LAB_OLD_DIR})
        target_compile_definitions(MUVoiceLab PRIVATE MU_LAB_OLD=1)
    endif()
endif()

if(MU_BUILD_TESTS)
    add_executable(MUMixLab Source/tests/MixLab.cpp)
    target_include_directories(MUMixLab PRIVATE Source)
    target_link_libraries(MUMixLab PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUMixLab)
    target_compile_definitions(MUMixLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
    add_executable(MUNullLab Source/tests/NullLab.cpp)
    target_include_directories(MUNullLab PRIVATE Source)
    target_link_libraries(MUNullLab PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUNullLab)
    target_compile_definitions(MUNullLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
    add_executable(MUChainLab Source/tests/ChainLab.cpp)
    target_include_directories(MUChainLab PRIVATE Source)
    target_link_libraries(MUChainLab PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUChainLab)
    target_compile_definitions(MUChainLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
    add_executable(MUMasterLab Source/tests/MasterLab.cpp)
    target_include_directories(MUMasterLab PRIVATE Source)
    target_link_libraries(MUMasterLab PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUMasterLab)
    target_compile_definitions(MUMasterLab PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
endif()

if(MU_BUILD_TESTS)
    add_executable(MUSession Source/tests/SessionHarness.cpp)
    target_include_directories(MUSession PRIVATE Source)
    target_link_libraries(MUSession PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUSession)
    target_compile_definitions(MUSession PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
endif()

if(MU_BUILD_TESTS)
    # Runs the built-in AI tutor for real: installs it from a feed, starts the helper, asks questions.
    juce_add_console_app(MUTutorCheck PRODUCT_NAME "MUTutorCheck")
    target_sources(MUTutorCheck PRIVATE Source/tests/TutorCheck.cpp Source/ai/LocalAI.cpp Source/ai/TutorKnowledge.cpp Source/ui/HelpText.cpp)
    target_include_directories(MUTutorCheck PRIVATE Source)
    target_compile_definitions(MUTutorCheck PRIVATE JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 MU_UPDATE_BASE_URL="${MU_UPDATE_BASE_URL}")
    target_link_libraries(MUTutorCheck PRIVATE juce::juce_core juce::juce_events juce::juce_data_structures juce::juce_cryptography
                          juce::juce_recommended_config_flags)
endif()

if(MU_BUILD_TESTS)
    # MU 2.0: the bridge without a browser ("bridge"), and real editors with the system's web view ("web").
    add_executable(MUWebCheck Source/tests/WebCheck.cpp)
    target_include_directories(MUWebCheck PRIVATE Source)
    target_link_libraries(MUWebCheck PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUWebCheck)
    target_compile_definitions(MUWebCheck PRIVATE JUCE_STANDALONE_APPLICATION=1 JUCE_MODAL_LOOPS_PERMITTED=1)
endif()

if(MU_BUILD_TESTS)
    add_executable(MUPreview Source/tests/PreviewHarness.cpp)
    target_include_directories(MUPreview PRIVATE Source)
    target_link_libraries(MUPreview PRIVATE MusicallyUnorthodox MUAssets juce::juce_audio_utils juce::juce_dsp)
    mu_harness_web(MUPreview)
    target_compile_definitions(MUPreview PRIVATE JUCE_STANDALONE_APPLICATION=1)
endif()
