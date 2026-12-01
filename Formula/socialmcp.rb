# Homebrew formula for the SocialMCP CLI. Lives in the socialmcp/homebrew-tap repo as Formula/socialmcp.rb:
#
#   brew install socialmcp/tap/socialmcp
#
# Each release builds a filled-in copy (version and checksums) as the `socialmcp.rb` asset on the
# GitHub release; copy it to the tap. The checksums below are placeholders until then.
class Socialmcp < Formula
  desc "Post and schedule to X, LinkedIn and more from your terminal"
  homepage "https://getsocialmcp.com"
  version "0.1.0"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/socialmcp/socialmcp-cli/releases/download/v#{version}/socialmcp-v#{version}-darwin-arm64.tar.gz"
      sha256 "REPLACE_WITH_SHA256_DARWIN_ARM64"
    end
    on_intel do
      url "https://github.com/socialmcp/socialmcp-cli/releases/download/v#{version}/socialmcp-v#{version}-darwin-x64.tar.gz"
      sha256 "REPLACE_WITH_SHA256_DARWIN_X64"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/socialmcp/socialmcp-cli/releases/download/v#{version}/socialmcp-v#{version}-linux-arm64.tar.gz"
      sha256 "REPLACE_WITH_SHA256_LINUX_ARM64"
    end
    on_intel do
      url "https://github.com/socialmcp/socialmcp-cli/releases/download/v#{version}/socialmcp-v#{version}-linux-x64.tar.gz"
      sha256 "REPLACE_WITH_SHA256_LINUX_X64"
    end
  end

  def install
    bin.install "socialmcp"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/socialmcp --version")
    # No key: a clear error and exit code 3.
    assert_match "Not logged in", shell_output("#{bin}/socialmcp whoami 2>&1", 3)
  end
end
