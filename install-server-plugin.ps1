$ErrorActionPreference = 'Stop'
$installerArgs = @($args)
for ($i = 0; $i -lt $installerArgs.Length; $i++) {
    if ($installerArgs[$i] -eq '-SillyTavernPath') { $installerArgs[$i] = '--host'; $i++ }
}
& node "$PSScriptRoot/dist/install.mjs" @installerArgs
exit $LASTEXITCODE
