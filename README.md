
ECMAScript
====

## 简体中文版（非官方译本）

**在线阅读：<https://hearsay316.github.io/ecma262/>>**

本仓库在 ECMA-262 英文原版的基础上提供完整的简体中文译本（正文第 1–29 章、附录 A–F 均已翻译），JS 语法与代码保持原样，仅翻译说明文字与代码注释。

| 版本 | 地址 |
| --- | --- |
| 网页版（可切换 EN / 双语 / 中） | <https://hearsay316.github.io/ecma262/> |
| 网页版（纯中文） | <https://hearsay316.github.io/ecma262/zh.html> |
| EPUB（纯中文） | <https://hearsay316.github.io/ecma262/ECMA-262-zh.epub> |
| EPUB（中英双语） | <https://hearsay316.github.io/ecma262/ECMA-262-bilingual.epub> |
| PDF（纯中文） | <https://hearsay316.github.io/ecma262/ECMA-262-zh.pdf> |

- 译文与工具位于分支 [`i18n/zh-CN`](https://github.com/hearsay316/ecma262/tree/i18n/zh-CN)，网站与电子书由该分支自动构建并发布到 [`gh-pages`](https://github.com/hearsay316/ecma262/tree/gh-pages)。
- 这是机器翻译、尚未经人工审校的非官方译本，与原文如有出入，以 [tc39.es 上的英文原版](https://tc39.es/ecma262/) 为准。
- 翻译规范、术语表与构建方法见 [`i18n/zh-CN/GLOSSARY.md`](i18n/zh-CN/GLOSSARY.md) 与 [`TRANSLATION_PLAN.md`](TRANSLATION_PLAN.md)。

## This repo（English）

## This repo

This repository contains the source for the current draft of ECMA-262,
the ECMAScript® Language Specification.

This source is processed to obtain a human-readable version,
which you can view [here](https://tc39.es/ecma262/).

If you want to explore how the specification was written, you can also view the source with its history in [searchfox](https://searchfox.org/ecma262/source/spec.html).

## Current Proposals

Proposals follow [the TC39 process](https://tc39.es/process-document/) and are tracked in the [proposals repository](https://github.com/tc39/proposals).

* [Finished Proposals](https://github.com/tc39/proposals/blob/HEAD/finished-proposals.md)
* [Active Proposals](https://github.com/tc39/proposals)
* [Stage 1 Proposals](https://github.com/tc39/proposals/blob/HEAD/stage-1-proposals.md)
* [Stage 0 Proposals](https://github.com/tc39/proposals/blob/HEAD/stage-0-proposals.md)
* [Inactive Proposals](https://github.com/tc39/proposals/blob/HEAD/inactive-proposals.md)

### Contributing New Proposals

Please see [Contributing to ECMAScript](/CONTRIBUTING.md) for the most up-to-date information on contributing proposals to this standard.

## Developing the Specification

After cloning, do `npm install` to set up your environment. You can then do `npm run build` to build the spec or `npm run watch` to set up a continuous build. The results will appear in the `out` directory, which you can use `npm run clean` to delete.

## Community

* [ES discourse](https://es.discourse.group/): Forum for ECMAScript discussion and questions
* [Matrix](https://github.com/tc39/how-we-work/blob/HEAD/matrix-guide.md): Chat
