; MU 2.0 preview for Windows: the VST3 plugin and the standalone app, installed beside the released plugin.
#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#ifndef Artefacts
  #define Artefacts "..\build\MusicallyUnorthodox_artefacts\Release"
#endif

[Setup]
AppId={{B41D7E0A-2C55-4F0E-8B7A-91C3A6D2E7F4}
AppName=MU 2 Preview
AppVersion={#AppVersion}
AppPublisher=Musically Unorthodox
AppPublisherURL=https://musicallyunorthodox.com
DefaultDirName={autopf}\MU 2 Preview
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputBaseFilename=MU2-Preview-Windows-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
PrivilegesRequired=admin
WizardStyle=modern
UninstallDisplayName=MU 2 Preview
CloseApplications=no

[Messages]
WelcomeLabel2=This installs MU 2 Preview (VST3 plugin and standalone app). It is a test build and installs beside Musically Unorthodox without changing it.%n%nClose your music software first. Afterwards, open it again and rescan plugins if MU 2 Preview does not show up.

[Files]
Source: "{#Artefacts}\VST3\MU 2 Preview.vst3\*"; DestDir: "{commoncf64}\VST3\MU 2 Preview.vst3"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Artefacts}\Standalone\MU 2 Preview.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\MU 2 Preview"; Filename: "{app}\MU 2 Preview.exe"
