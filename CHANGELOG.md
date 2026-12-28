# Changelog

## [0.2.0](https://github.com/Vivswan/poplin/compare/v0.1.5...v0.2.0) (2026-12-28)


### Features

* **app:** the Settings screen says where the records are, and Usage shows no D1 limit on a libSQL install ([#545](https://github.com/Vivswan/poplin/issues/545)) ([ff65406](https://github.com/Vivswan/poplin/commit/ff6540622ff1c051918b97b15e975f70df5e1d06))
* **cloudflare:** keep an install's sites in an S3 bucket of your own ([#537](https://github.com/Vivswan/poplin/issues/537)) ([80332f4](https://github.com/Vivswan/poplin/commit/80332f41fbf3c819ce82e1463e3244f577092299))
* **cloudflare:** keep the records in a libSQL database of your own ([#540](https://github.com/Vivswan/poplin/issues/540)) ([c7f0ddf](https://github.com/Vivswan/poplin/commit/c7f0ddf3cb6b770ad4be101e12a9866eb5cadcaf))
* **core:** a read-only mark on a batch, so a libSQL server reads without the write lock ([#524](https://github.com/Vivswan/poplin/issues/524)) ([35c7e3a](https://github.com/Vivswan/poplin/commit/35c7e3a780eec887c43b3e804d172d137ec35e0b))
* **core:** a SQL driver on a libSQL server over HTTP ([#518](https://github.com/Vivswan/poplin/issues/518)) ([65b8b43](https://github.com/Vivswan/poplin/commit/65b8b43a89dc1f47d5eac66dbad389dfca5f2947))
* **core:** an object store and upload tickets over the S3 API ([#513](https://github.com/Vivswan/poplin/issues/513)) ([2f4c42e](https://github.com/Vivswan/poplin/commit/2f4c42e2e314889aa81214dec57d2ac85f444965))
* **dashboard:** a token is made on the Tokens tab and shown once, beside the approved login ([#573](https://github.com/Vivswan/poplin/issues/573)) ([1854df5](https://github.com/Vivswan/poplin/commit/1854df577c49c5a761558c3327284249368b4d7c))


### Bug Fixes

* **cli:** a route or a path that is not found is named as such, with no list hint ([#561](https://github.com/Vivswan/poplin/issues/561)) ([d6b358a](https://github.com/Vivswan/poplin/commit/d6b358a41e6a58fdb9283b6d74428ec1027a2baf))
* **cli:** count a resent file once in the import's and the publish's progress ([#526](https://github.com/Vivswan/poplin/issues/526)) ([8e1a50b](https://github.com/Vivswan/poplin/commit/8e1a50b7fe5a2a9d4da2221aca03c7f1548c4b92))
* **cli:** finish a publish once a page of missing files while every file it lacks may still go again ([#532](https://github.com/Vivswan/poplin/issues/532)) ([e5166a8](https://github.com/Vivswan/poplin/commit/e5166a8b984f70aeefbfc68ed502c09be38dc277))
* **cli:** resend a file that changed since the manifest instead of ending the publish ([#521](https://github.com/Vivswan/poplin/issues/521)) ([7fb5dad](https://github.com/Vivswan/poplin/commit/7fb5dad7571e75d12e4fb6f6dcb72437f48b761a))
* **cli:** say an upload ran out or was given up, not that a site is missing ([#534](https://github.com/Vivswan/poplin/issues/534)) ([7791251](https://github.com/Vivswan/poplin/commit/7791251c32c2a005ce559b71ae75ccffb28c9c2e))
* **cloudflare:** a cancel during the release fetch is a cancel, not an unreachable website ([#565](https://github.com/Vivswan/poplin/issues/565)) ([7431d26](https://github.com/Vivswan/poplin/commit/7431d264d32bfd5ade8b0d0952002db88e938722))
* **cloudflare:** a scheduled run admits its day-start pieces under the outside pool ([#570](https://github.com/Vivswan/poplin/issues/570)) ([0b19468](https://github.com/Vivswan/poplin/commit/0b194685c55cc9f0d024ce8a564aa0bfa8e5f798))
* **cloudflare:** hold an own bucket to a release its Worker can serve ([#544](https://github.com/Vivswan/poplin/issues/544)) ([b7fc8d5](https://github.com/Vivswan/poplin/commit/b7fc8d507f3c8963e58885d74e1dd1e1000dd630))
* **cloudflare:** probe an own bucket before the database is stamped ([#546](https://github.com/Vivswan/poplin/issues/546)) ([ecff094](https://github.com/Vivswan/poplin/commit/ecff0947d5947e430a43c461c0c78e9d0c55886f))
* **cloudflare:** run each round of a job in a Workflow instance of its own ([#514](https://github.com/Vivswan/poplin/issues/514)) ([3e5f558](https://github.com/Vivswan/poplin/commit/3e5f558ac1a5a6c65bbf6b09863b13f5c0aaca88))
* **cloudflare:** stop a job's chain of instances within one invocation's allowance ([#523](https://github.com/Vivswan/poplin/issues/523)) ([d516d15](https://github.com/Vivswan/poplin/commit/d516d15394b939e6f41386cf1e0a0d21eab5a7f7))
* **cloudflare:** the retry probe stops on a chain read short, and judges sharing by the copy rounds alone ([#536](https://github.com/Vivswan/poplin/issues/536)) ([e013dd1](https://github.com/Vivswan/poplin/commit/e013dd13c4c37f82ba668c035ae67a3eb88cf940))
* **core:** a copy's guard on the caller's calls reads the database's line on a shared pool ([#552](https://github.com/Vivswan/poplin/issues/552)) ([f70bf1d](https://github.com/Vivswan/poplin/commit/f70bf1dddc4b86b5c3536ac7939750952ea15f1c))
* **core:** a database behind fetch and a store behind fetch share one pool of outside calls ([#551](https://github.com/Vivswan/poplin/issues/551)) ([b9be9b3](https://github.com/Vivswan/poplin/commit/b9be9b3815c03437c3560f2964c3840aebc83a14))
* **core:** a folder named after a key the rules refuse is counted as foreign, not listed and refused ([#560](https://github.com/Vivswan/poplin/issues/560)) ([b57f736](https://github.com/Vivswan/poplin/commit/b57f736b75415f83c450cfdab79581dce19a800a))
* **core:** an upload ticket never outlives its upload ([#525](https://github.com/Vivswan/poplin/issues/525)) ([6c39b5a](https://github.com/Vivswan/poplin/commit/6c39b5a51c4f8e23d2dcc1dc87d78429c07ffc40))
* **core:** list a key the rules refuse as foreign, and remove it with its folder ([#516](https://github.com/Vivswan/poplin/issues/516)) ([cede702](https://github.com/Vivswan/poplin/commit/cede702077f59225108519a9e6ce5b569f99a8fc))
* **core:** list a key with a backslash as foreign on every store, shown nowhere and removed with its folder ([#530](https://github.com/Vivswan/poplin/issues/530)) ([ea0c6d3](https://github.com/Vivswan/poplin/commit/ea0c6d30a96a30b15b8f85abdff80a9e661e494a))
* **core:** measure a manifest's paths against the store's key headroom ([#517](https://github.com/Vivswan/poplin/issues/517)) ([eb6308e](https://github.com/Vivswan/poplin/commit/eb6308e65fc3982be87e67cf0b41a24c81caa0e3))
* **core:** measure a served, exported, or listed path against the store's own bound ([#520](https://github.com/Vivswan/poplin/issues/520)) ([1d43bd3](https://github.com/Vivswan/poplin/commit/1d43bd362df7120beeb97b064da399791a6b728c))
* **core:** the schema ledger is read in a batch that may write, so a read beside an open upgrade waits for it ([#535](https://github.com/Vivswan/poplin/issues/535)) ([a977fb3](https://github.com/Vivswan/poplin/commit/a977fb3cdbe3527bba869059909cec842441986c))


### Miscellaneous Chores

* release the own bucket and the own database as 0.2.0 ([52925da](https://github.com/Vivswan/poplin/commit/52925da88edbaf9db705edfeb9a55df80ff4c942))

## [0.1.5](https://github.com/Vivswan/poplin/compare/v0.1.4...v0.1.5) (2026-12-07)


### Features

* **website:** add a dashboard login link to each Demo menu row ([#506](https://github.com/Vivswan/poplin/issues/506)) ([cb9741f](https://github.com/Vivswan/poplin/commit/cb9741f08f61ed42f0757ad018d5a12d0e5c5fc4))


### Bug Fixes

* **cloudflare:** stop listing accounts after the reported total is read ([#507](https://github.com/Vivswan/poplin/issues/507)) ([53763a0](https://github.com/Vivswan/poplin/commit/53763a07739a17f301adca933eef50f583e88769))
* **dashboard:** show the version alone in the Version row ([#509](https://github.com/Vivswan/poplin/issues/509)) ([35d5ffa](https://github.com/Vivswan/poplin/commit/35d5ffa8e57d3dd4b0c970096ac8081c3b79cf73))

## [0.1.4](https://github.com/Vivswan/poplin/compare/v0.1.3...v0.1.4) (2026-11-28)


### Features

* **cloudflare:** turn away an API request with no token before the Worker runs ([#501](https://github.com/Vivswan/poplin/issues/501)) ([beea418](https://github.com/Vivswan/poplin/commit/beea41846d615b5d766f46c47fba79e979e9a8bc))
* **dashboard:** check for a new version now, from Settings ([#494](https://github.com/Vivswan/poplin/issues/494)) ([6135a30](https://github.com/Vivswan/poplin/commit/6135a30b16599a8ddd0ee93c53cff0e7457b4c88))
* **dashboard:** show a setting's key beside its name ([#492](https://github.com/Vivswan/poplin/issues/492)) ([2a73102](https://github.com/Vivswan/poplin/commit/2a73102acf90bee0cee81ca37b64b9d8cb4839fc))

## [0.1.3](https://github.com/Vivswan/poplin/compare/v0.1.2...v0.1.3) (2026-11-24)


### Features

* choose when a token expires, and change it later ([#487](https://github.com/Vivswan/poplin/issues/487)) ([faa7d03](https://github.com/Vivswan/poplin/commit/faa7d031082cd482a3f7c45a16f46174d4dfe9f8))
* **cli:** end a finished install and login with how to give the agent poplin ([#479](https://github.com/Vivswan/poplin/issues/479)) ([eb1602f](https://github.com/Vivswan/poplin/commit/eb1602fe0ee697cd0896069f514afce95984cfda))
* **cli:** show the token step as four steps and one link, not a wall of text ([#472](https://github.com/Vivswan/poplin/issues/472)) ([7090ca1](https://github.com/Vivswan/poplin/commit/7090ca116c8ff8c462232c359a667cf1727f5e65))
* **dashboard:** copy the whole status of the Domain screen ([#474](https://github.com/Vivswan/poplin/issues/474)) ([f8ac32b](https://github.com/Vivswan/poplin/commit/f8ac32b57ff265da454ae09a6cf48517a6c56e41))
* **dashboard:** fold a site's files, versions, and details, and change a value by its pencil ([#489](https://github.com/Vivswan/poplin/issues/489)) ([4a71baf](https://github.com/Vivswan/poplin/commit/4a71baf229a05a04ef54e039914a9034f9ae7022))
* **dashboard:** list a site's files in its panel ([#488](https://github.com/Vivswan/poplin/issues/488)) ([e1a2fe3](https://github.com/Vivswan/poplin/commit/e1a2fe3b82d840b79722792d6bf2bfc22d3ac004))
* **dashboard:** show the version in Settings beside the update, not in the side menu ([#476](https://github.com/Vivswan/poplin/issues/476)) ([4b6a5d4](https://github.com/Vivswan/poplin/commit/4b6a5d41db2501d1ed50f22c38e49b66dd16fb8f))
* install poplin in Claude Code as a plugin, with its MCP server and its skill ([#483](https://github.com/Vivswan/poplin/issues/483)) ([9270344](https://github.com/Vivswan/poplin/commit/92703446f16e4f9efbb15e2ad3f9584d6892d5ef))
* type or paste the whole login code, which the CLI copies for you ([#477](https://github.com/Vivswan/poplin/issues/477)) ([700fea6](https://github.com/Vivswan/poplin/commit/700fea6bd90044265ee5017e894f87246b3d0760))
* **website:** show the skills install line in the Start block ([#484](https://github.com/Vivswan/poplin/issues/484)) ([2b12139](https://github.com/Vivswan/poplin/commit/2b1213976dd066b1d390016c2ef6d4c20949d449))


### Bug Fixes

* **cli:** redraw only the spinner while a step runs ([#481](https://github.com/Vivswan/poplin/issues/481)) ([478b52d](https://github.com/Vivswan/poplin/commit/478b52d107483e2fa074c7fb128af4abad01ee17))
* **cli:** say a skipped optional row in one short line, with the step that is true for the run ([#473](https://github.com/Vivswan/poplin/issues/473)) ([134e629](https://github.com/Vivswan/poplin/commit/134e629dd4e897dad7464a459bbdbb5a35e30459))
* **cloudflare:** make the account's workers.dev subdomain when a fresh account has none ([#480](https://github.com/Vivswan/poplin/issues/480)) ([82ca725](https://github.com/Vivswan/poplin/commit/82ca72529da2248861a5c380411c4ff0dd36deeb))
* **cloudflare:** ride out a bucket name Cloudflare still holds after a removal ([#490](https://github.com/Vivswan/poplin/issues/490)) ([5743684](https://github.com/Vivswan/poplin/commit/5743684092622cad9b0076f987010436a39078db))
* show the hand pointer over every control that can be pressed ([#485](https://github.com/Vivswan/poplin/issues/485)) ([2ab6d51](https://github.com/Vivswan/poplin/commit/2ab6d515d794cc3458d0a6ba039a105a9a5de873))

## [0.1.2](https://github.com/Vivswan/poplin/compare/v0.1.1...v0.1.2) (2026-11-19)


### Features

* **website:** show the one install command on the home page ([#457](https://github.com/Vivswan/poplin/issues/457)) ([3f719d3](https://github.com/Vivswan/poplin/commit/3f719d3ea6e840be2c5846f61a371655737eb528))
* **website:** show what is requested, not built, in the comparison ([#458](https://github.com/Vivswan/poplin/issues/458)) ([b19c4b0](https://github.com/Vivswan/poplin/commit/b19c4b0e47403ca384504dd10b8b3d2cba0f6e0c))

## [0.1.1](https://github.com/Vivswan/poplin/compare/v0.1.0...v0.1.1) (2026-11-18)


### Features

* **cloudflare:** offer the Cloudflare login beside the email code and the passkey ([#440](https://github.com/Vivswan/poplin/issues/440)) ([c34ff10](https://github.com/Vivswan/poplin/commit/c34ff109940ff60e5dfe3cfe838ee1bb4589b7e6))

## 0.1.0 (2026-11-18)


### Features

* **access:** a site is private, unlisted, or public, and users log in with an email code or a passkey ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **backup:** export every site and the settings as one zip, and import it ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **cli:** manage the sites and the install from a terminal, and see a change first with --dry-run ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **dashboard:** the screens Sites, Activity, Usage, Access, Domain, and Settings ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **install:** one command installs poplin in your Cloudflare account, under your domain or without one ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **limits:** settings cap storage, a day's files, and requests, and a budget alert emails the users you choose ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **publish:** publish one HTML file or a folder, from an AI agent or from the command line ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
* **upkeep:** update the install, go back a version of a site, check the install and repair it ([c273dfd](https://github.com/Vivswan/poplin/commit/c273dfd37af95f6a01e4acb01794f4dec01cc62f))
