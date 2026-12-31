### Fixed

- **Pull requests:** one large repository that doesn't answer no longer leaves the pull requests of your other repositories marked as not answered
- **Pull requests:** once GitHub answers again, your Mac and your phone show the same fresh state instead of one of them saying "Not refreshed" for another minute or two
- **Pull requests:** when the project's GitHub account is signed out, its pull requests say so and offer to sign in, instead of saying the host did not answer
- **Pull requests:** signing in to GitHub from a pull request opens Settings → Integrations and leaves the account you use in Terminal as it is; the pull requests then show their state by themselves within two minutes, on your phone too
- **Pull requests:** a long repository name is shortened beside the fix switch instead of running under it
- **GitHub accounts:** when the Keychain is slow to answer, or does not answer at all, agents keep the GitHub account they have instead of being refused as signed out, and never get another account (needs `gh` 2.103 or newer)

### Internal

- Test repositories are made without git's sample files, and a test run cut short leaves no processes behind
