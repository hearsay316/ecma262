# ECMA-262 简体中文术语表与翻译规范（v0）

本文档记录 `i18n/zh-CN/*.zh.txt` 翻译中已确立的术语约定、算法步骤句式、代码与注释处理原则及标记保留规则。翻译后续章节时保持与此一致；新增或修订术语时同步更新本文件。

---

## 1. 基本原则

### 1.1 代码与注释边界
- **不翻译**：JavaScript 源代码语法、标识符、字面量、运算符、关键字、API 名称、内建对象名、文法非终结符与终结符、抽象操作名、内部槽（`[[...]]`）、内建记号（`%...%`）、算法变量名（`_x_`）、规范枚举值（`~...~`）、语言字面值（`*true*`、`*undefined*` 等）、标准编号与人名。
- **要翻译**：代码块中的注释（`// ...`、`/* ... */`，在构建后处理阶段替换 `.hljs-comment`）、规范正文、表格说明、图注与 `alt` 文本、NOTE / Editor's Note 注释框、算法步骤中的自然语言叙述。

### 1.2 标点与排版
- 中文正文统一使用**全角标点**（`，。；：？！（）“”、《》`），仅在嵌入的抽象操作调用签名等代码形式处保留半角括号（例如 `ThrowCompletion(...)`）。
- 中文与拉丁字母、数字之间保留一个半角空格（如 `第 5 版`、`ECMAScript 规范`），紧邻全角标点时不额外加空格。
- 英文序数后缀（如 `5<sup>th</sup>`）在中文中去掉，版次统一写作“第 N 版”（阿拉伯数字）；引言等叙述性段落中按语境可用“第一版”“第六版”或“第 11 版”。
- 术语首次定义处（对应原文 `<dfn>`）可在中文译名后用全角括号附注英文原词，如 `<i>宿主</i>（host）`、`<i>语法导向操作</i>（syntax-directed operation）`；后续反复出现处不再重复括注。

### 1.3 标记与受保护记号（由 `scripts/i18n/check.mjs` 强制校验）
- **保留全部 HTML 标签及其关键属性**（如 `<emu-xref href="...">`、`<a href="...">`、`<code>`、`<sub>`、`<sup>`、`<br>`）。
- **不得重复定义锚点**：原文中的 `<dfn id="..." oldids="..." variants="..." aoid="...">` 在译文中改为 `<i>...</i>`，不得携带 `id`、`oldids`、`variants`、`aoid` 属性（所有锚点由英文原文唯一定义）。`<emu-not-ref>` 仅用于英文防自动链接，译文可省略。
- **原样保留 ecmarkdown 行内记号**：`_var_`、`*val*`、`~const~`、`` `code` ``、`[[Slot]]`、`%Intrinsic%`、`|NonTerminal|`、以及 `? Op(` / `! Op(` 调用前缀。
- **数字严格一致**：原文与译文中的数字多重集必须一致（英文 `<Month> YYYY` 日期与中文 `YYYY 年 M 月` 由校验器自动对应校验）。

---

## 2. 核心术语表（v0）

### 2.1 文档结构与规范用语
| 英文 | 中文译法 | 备注 |
| --- | --- | --- |
| clause | 条款 | |
| subclause | 子条款 | |
| Annex | 附录 | `Annex A (normative)` → `附录 A（规范性）`；`(informative)` → `（资料性）` |
| must / must not | 必须 / 不得 | RFC / ISO 规范用语 |
| may / should / should not | 可以 / 应当 / 不应 | |
| conforming implementation | 符合规范的实现 | |
| implementation | 实现 | |
| facility | 设施 | |
| feature | 功能 | |
| behaviour | 行为 | 规范使用英式拼写 |
| Normative Optional | 规范性可选 | |
| Legacy | 遗留 | |
| Deprecated | 已弃用 | |
| notational conventions | 记法约定 | |
| edition | 第 N 版 | |
| Project Editor | 项目编辑 | |
| Ecma General Assembly | Ecma 大会 | |
| editorial error | 编辑错误 | |

### 2.2 宿主与实现分层
| 英文 | 中文译法 | 备注 |
| --- | --- | --- |
| host | 宿主 | |
| host hook | 宿主挂钩 | |
| host-defined | 宿主定义的 | |
| implementation-defined | 实现定义的 | |
| implementation-approximated | 实现近似的 | |
| built-in | 内置 | 如内置函数、内置对象 |
| intrinsic | 内建 | 如内建对象 `%Object%` |
| strict mode | 严格模式 | |
| strict variant | 严格变体 | |
| Forbidden Extension | 禁止扩展 | |

### 2.3 语言概念与数据类型
| 英文 | 中文译法 | 备注 |
| --- | --- | --- |
| source text | 源文本 | |
| prototype | 原型 | |
| constructor | 构造函数 | |
| attribute | 特性 | 属性特性（Property Attributes） |
| property | 属性 | |
| operator | 运算符 | |
| keyed collections | 键控集合 | |
| future reserved words | 未来保留字 | |
| primitive value / primitive type | 原始值 / 原始类型 | |
| object | 对象 | 指代语言类型名时保留 `Object` |
| Undefined / Null / Boolean / String / Symbol / Number / BigInt | 保留英文 | 涉及类型名时保留英文；泛指概念时可用“字符串”“对象”等 |
| Realm / Promise / Map / Set / Proxy / TypedArray / ArrayBuffer | 保留英文 | 内建/规范专有概念，Realm 暂保留英文 |
| mathematical value | 数学值 | |
| extended mathematical value | 扩展数学值 | |
| integral Number | 整数值的 Number | 区别于数学值 `integer`（整数） |
| clamping | 钳制 | |
| interval / inclusive interval | 区间 / 闭区间 | |
| values without identity / value with identity | 没有同一性的值 / 有同一性的值 | |
| specification identity / language identity | 规范同一性 / 语言同一性 | |

### 2.4 文法与解析
| 英文 | 中文译法 | 备注 |
| --- | --- | --- |
| grammar | 文法 | |
| syntax | 语法 | |
| context-free grammar | 上下文无关文法 | |
| lexical grammar | 词法文法 | |
| syntactic grammar | 语法文法 | |
| RegExp grammar | 正则表达式文法 | |
| runtime grammar | 运行时文法 | |
| supplemental grammar | 补充文法 | |
| production | 产生式 | |
| chain production | 链式产生式 | |
| restricted production | 受限产生式 | |
| left-hand side / right-hand side | 左部 / 右部 | |
| terminal / nonterminal | 终结符 / 非终结符 | |
| goal symbol | 目标符 | |
| token | 记号 | |
| parse / parse tree / Parse Node | 解析 / 解析树 / 解析节点 | |
| must cover / covered | 必须覆盖 / 覆盖 | 补充文法覆盖关系 |
| lookahead restriction | 向前看限制 | |
| automatic semicolon insertion | 自动分号插入 | |
| source text matched by | 所匹配的源文本 | |

### 2.5 算法、语义与完成记录
| 英文 | 中文译法 | 备注 |
| --- | --- | --- |
| abstract operation | 抽象操作 | |
| syntax-directed operation | 语法导向操作 | |
| static semantics | 静态语义 | |
| runtime semantics | 运行时语义 | |
| Early Error Rule | 早期错误规则 | |
| Completion Record | 完成记录 | 构造字面量 `Completion Record { ... }` 保留原文 |
| normal completion | 正常完成 | |
| abrupt completion | 突然完成 | |
| throw completion | 抛出完成 | |
| alias | 别名 | 算法中 `Let _x_ be ...` 声明的具名别名 |
| Abstract Closure | 抽象闭包 | |
| execution context | 执行上下文 | |
| Data Block | 数据块 | |
| Private Name | 私有名 | |
| Property Descriptor | 属性描述符 | |
| Reference Record | 引用记录 | 标题保留 `Reference Record 规范类型` |
| Environment Record | 环境记录 | 标题保留 `Environment Record 规范类型` |
| Shared Data Block | 共享数据块 | |
| ordinary object / exotic object | 普通对象 / 奇异对象 | |
| own property / inherited property | 自有属性 / 继承属性 | |
| data property / accessor property | 数据属性 / 访问器属性 | |
| property key / property name | 属性键 / 属性名 | |
| integer index / array index | 整数索引 / 数组索引 | |
| internal method / internal slot | 内部方法 / 内部槽 | |
| essential internal methods | 基本内部方法 | |
| well-known symbols / well-known intrinsics | 知名符号 / 知名内建对象 | |
| leading surrogate / trailing surrogate / surrogate pair | 前导代理 / 尾随代理 / 代理对 | |
| strict partial order / strict total order | 严格偏序 / 严格全序 | |

---

## 3. 算法步骤标准句式

为保证全规范数千个算法的译文风格统一，算法步骤遵循以下固定句式：

| 英文句式 | 中文标准译法 |
| --- | --- |
| `Let _x_ be _expr_.` | `令 _x_ 为 _expr_。` |
| `Let _x_ be ? _Op_(...).` | `令 _x_ 为 ? _Op_(...)。` |
| `Let _x_ be ! _Op_(...).` | `令 _x_ 为 ! _Op_(...)。` |
| `Set _x_ to _expr_.` | `将 _x_ 设为 _expr_。` |
| `If _cond_, then` | `如果 _cond_，则` |
| `If _cond_, return _expr_.` | `如果 _cond_，返回 _expr_。` |
| `Else if _cond_, then` | `否则，如果 _cond_，则` |
| `Else,` | `否则，` |
| `Return _expr_.` | `返回 _expr_。` |
| `Return ? _expr_.` | `返回 ? _expr_。` |
| `Perform _Op_(...).` | `执行 _Op_(...)。` |
| `Assert: _prop_.` | `断言：_prop_。` |
| `NOTE: _text_.` | `注：_text_。` |
| `For each _x_ of _list_, do` | `对于 _list_ 中的每个 _x_，执行` |
| `Repeat, while _cond_` | `重复，当 _cond_ 时` |
| `Throw a *TypeError* exception.` | `抛出 *TypeError* 异常。` |
| `_SDO_ of \|NT\|` | `对 \|NT\| 的 _SDO_` |
| `Perform _SDO_ of _node_ with argument _a_.` | `带参数 _a_ 对 _node_ 执行 _SDO_。` |

---

## 4. 目录与工作流约定

- 译文按顶级条款拆分存放在 `i18n/zh-CN/<clause-id>.zh.txt`，使用无转义纯文本块格式：
  ```text
  @<12位sha1>
  中文译文（可多行；若刻意保留英文则写 `@<id> keep`）
  ```
- 原文清单 `i18n/zh-CN/units/<clause-id>.en.txt` 由 `node scripts/i18n/extract.mjs` 自动生成，不手改。
- 每次修改译文后运行：
  1. `node scripts/i18n/check.mjs`（校验受保护记号、锚点与排版）
  2. `node scripts/i18n/build.mjs`（生成 `out/i18n/index.html` 双语版与 `out/i18n/zh.html` 纯中文版）
