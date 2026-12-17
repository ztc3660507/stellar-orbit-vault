# Load the isolated local toolchain in this PowerShell session only.
$orbitTools = 'D:\Codex\Tools\orbit-rust'
if (Test-Path "$orbitTools\cargo\bin\cargo.exe") {
    $env:CARGO_HOME = "$orbitTools\cargo"
    $env:RUSTUP_HOME = "$orbitTools\rustup"
    $env:Path = "$env:CARGO_HOME\bin;$orbitTools\mingw64\bin;$env:Path"
}
$env:Path = "D:\Codex\Tools\stellar-cli;$env:Path"
$env:RUST_MIN_STACK = '8388608'
