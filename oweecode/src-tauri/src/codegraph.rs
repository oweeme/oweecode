// Function-level code graph for the Flows view ("Funciones" tab).
//
// Parses JS/TS/JSX/TSX, Vue/Svelte/HTML <script>, PHP, Go, Python and Rust with
// tree-sitter and returns:
//  - symbols: functions, methods, classes, one "file" symbol per file (its
//    top-level code), backend routes and external endpoints
//  - calls: who calls whom, plus the bridges between front and back:
//      fetch/axios/http.post/$.ajax/<form action> -> route -> controller method
//      invoke('cmd') -> #[tauri::command] fn cmd
//    and PHP include/require between files.
// Calls are resolved without running the code: same file, imported files,
// `Class::method` / `$this->method`, and finally the closest folder. Edges that
// rely only on the name are marked `sure: false`.

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tree_sitter::{Node, Parser};

const MAX_FILES: usize = 25_000;
const MAX_BYTES: usize = 800_000;

#[derive(Serialize, Clone, Debug)]
pub struct Sym {
    pub name: String,
    pub kind: String,
    pub file: String,
    pub line: u32,
    pub end: u32,
    pub lang: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub parent: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub sig: String,
}

#[derive(Serialize, Debug)]
pub struct Call {
    pub from: u32,
    pub to: u32,
    pub kind: &'static str,
    pub line: u32,
    pub sure: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub label: String,
}

#[derive(Serialize)]
pub struct CodeGraph {
    pub framework: String,
    pub symbols: Vec<Sym>,
    pub calls: Vec<Call>,
    pub files: usize,
    pub truncated: bool,
    pub ms: u128,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Lang {
    Js,
    Ts,
    Tsx,
    Php,
    Go,
    Py,
    Rs,
}

struct Def {
    name: String,
    kind: &'static str,
    parent: String,
    line: u32,
    end: u32,
    sig: String,
}
struct RawCall {
    from: usize,
    name: String,
    qual: String,
    line: u32,
    new: bool,
}
struct ClientReq {
    from: usize,
    method: String,
    url: String,
    line: u32,
    invoke: bool,
}
enum Handler {
    Node(usize),
    Named { name: String, qual: String },
    Local(String),
    Def(usize),
    Here,
}
struct Route {
    from: usize,
    method: String,
    path: String,
    line: u32,
    handler: Handler,
    invoke: bool,
}
struct Facts {
    file: String,
    lang: &'static str,
    defs: Vec<Def>,
    calls: Vec<RawCall>,
    reqs: Vec<ClientReq>,
    routes: Vec<Route>,
    includes: Vec<(String, u32)>,
}

fn re(p: &str) -> regex::Regex {
    regex::Regex::new(p).expect("valid regex")
}

struct Res {
    tpl: regex::Regex,
    php_var: regex::Regex,
    py_brace: regex::Regex,
    method_kw: regex::Regex,
    url_kw: regex::Regex,
    php_arr: regex::Regex,
    py_methods: regex::Regex,
    rs_actix: regex::Regex,
    form: regex::Regex,
    form_method: regex::Regex,
    vue_on: regex::Regex,
    html_on: regex::Regex,
    script: regex::Regex,
    template: regex::Regex,
    client_q: regex::Regex,
    group_prefix: regex::Regex,
    wrapper: regex::Regex,
    next_api: regex::Regex,
}
fn res() -> Res {
    Res {
        tpl: re(r"\$\{[^}]*\}"),
        php_var: re(r"\{\$[^}]*\}|\$\w+(?:->\w+|\[[^\]]*\])*"),
        py_brace: re(r"\{[^}]*\}"),
        method_kw: re(r#"(?i)\b(?:method|type)\s*:\s*['"`](\w+)['"`]"#),
        url_kw: re(r#"\burl\s*:\s*(['"`][^'"`]*['"`])"#),
        php_arr: re(r#"([\w\\]+)::class\s*,\s*['"](\w+)['"]"#),
        py_methods: re(r#"methods\s*=\s*[\[\(]\s*['"](\w+)['"]"#),
        rs_actix: re(r#"#\[\s*(?:actix_web::|rocket::)?(get|post|put|patch|delete|head)\s*\(\s*"([^"]*)""#),
        form: re(r#"(?is)<form\b([^>]*)>"#),
        form_method: re(r#"(?i)\bmethod\s*=\s*["']?(\w+)"#),
        vue_on: re(r#"(?:@|v-on:)[\w.:-]+\s*=\s*"\s*(?:await\s+)?([A-Za-z_$][\w$]*)"#),
        html_on: re(r#"(?i)\bon\w+\s*=\s*["']\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\("#),
        script: re(r#"(?is)<script\b([^>]*)>(.*?)</script>"#),
        template: re(r#"(?is)<template\b[^>]*>(.*)</template>"#),
        client_q: re(r"(?i)(^|[^a-z])(axios|https?|api|client|request|req|fetcher|ky|ajax|rest|backend|service|instance|requests|httpx|session|reqwest)\w*$"),
        group_prefix: re(r#"prefix\(\s*['"]([^'"]+)['"]"#),
        wrapper: re(r"(?i)^(?:api|http|request|fetch|call|send)(?:json|api)?_?(get|post|put|patch|delete|del)?(?:json|request)?$"),
        next_api: re(r"(?:^|/)(?:pages|app|server)/(api/.*?)(?:/route|/index)?(?:\.(get|post|put|patch|delete))?\.(?:js|ts|mjs|jsx|tsx)$"),
    }
}

const VERBS: &[&str] = &[
    "get", "post", "put", "patch", "delete", "head", "options",
];
const SELF_Q: &[&str] = &["this", "self", "$this", "static", "Self", "cls", "parent", "super"];

fn lang_of(ext: &str) -> Option<Lang> {
    Some(match ext {
        "js" | "jsx" | "mjs" | "cjs" | "vue" | "svelte" | "html" | "htm" => Lang::Js,
        "ts" | "mts" | "cts" => Lang::Ts,
        "tsx" => Lang::Tsx,
        "php" => Lang::Php,
        "go" => Lang::Go,
        "py" => Lang::Py,
        "rs" => Lang::Rs,
        _ => return None,
    })
}
fn lang_name(l: Lang) -> &'static str {
    match l {
        Lang::Js => "JavaScript",
        Lang::Ts | Lang::Tsx => "TypeScript",
        Lang::Php => "PHP",
        Lang::Go => "Go",
        Lang::Py => "Python",
        Lang::Rs => "Rust",
    }
}

struct Parsers {
    p: HashMap<u8, Parser>,
}
impl Parsers {
    fn new() -> Self {
        Parsers { p: HashMap::new() }
    }
    fn get(&mut self, l: Lang) -> &mut Parser {
        self.p.entry(l as u8).or_insert_with(|| {
            let mut p = Parser::new();
            let lang: tree_sitter::Language = match l {
                Lang::Js => tree_sitter_javascript::LANGUAGE.into(),
                Lang::Ts => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
                Lang::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
                Lang::Php => tree_sitter_php::LANGUAGE_PHP.into(),
                Lang::Go => tree_sitter_go::LANGUAGE.into(),
                Lang::Py => tree_sitter_python::LANGUAGE.into(),
                Lang::Rs => tree_sitter_rust::LANGUAGE.into(),
            };
            p.set_language(&lang).expect("grammar version");
            p
        })
    }
}

fn is_fn_literal(kind: &str) -> bool {
    matches!(
        kind,
        "arrow_function"
            | "function_expression"
            | "function"
            | "generator_function"
            | "anonymous_function"
            | "anonymous_function_creation_expression"
            | "func_literal"
            | "lambda"
            | "closure_expression"
    )
}

/// Last identifier of a receiver/qualifier: `$this->db` -> `db`, `api.v1` -> `v1`.
fn qual_last(q: &str) -> String {
    let q = q.trim().trim_end_matches("()");
    let cut = q
        .rfind(['.', ':', '\\', '>', '?'])
        .map(|i| &q[i + 1..])
        .unwrap_or(q);
    cut.trim_start_matches('$').trim_start_matches('&').trim_start_matches('*').to_string()
}

fn first_line_sig(text: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    let cut = line.find('{').map(|i| &line[..i]).unwrap_or(line).trim_end();
    cut.chars().take(140).collect()
}

struct Ex<'a> {
    src: &'a [u8],
    lang: Lang,
    offset: u32,
    frontend: bool,
    facts: &'a mut Facts,
    forced: HashMap<usize, String>,
    /// route groups: (start byte, end byte, prefix) of the group's callback
    prefixes: Vec<(usize, usize, String)>,
    node_def: HashMap<usize, usize>,
    r: &'a Res,
}

impl<'a> Ex<'a> {
    fn text(&self, n: Node) -> &'a str {
        n.utf8_text(self.src).unwrap_or("")
    }
    fn line(&self, n: Node) -> u32 {
        n.start_position().row as u32 + 1 + self.offset
    }
    fn end(&self, n: Node) -> u32 {
        n.end_position().row as u32 + 1 + self.offset
    }
    fn field_text(&self, n: Node, f: &str) -> Option<String> {
        n.child_by_field_name(f).map(|c| self.text(c).to_string())
    }

    fn args(&self, args: Option<Node<'a>>) -> Vec<Node<'a>> {
        let Some(a) = args else { return vec![] };
        let mut cur = a.walk();
        a.named_children(&mut cur)
            .filter(|c| !c.kind().contains("comment"))
            .map(|c| {
                if c.kind() == "argument" {
                    c.named_child(0).unwrap_or(c)
                } else {
                    c
                }
            })
            .collect()
    }

    /// A URL/path from a string literal, template or concatenation. Dynamic parts become ":p".
    fn url_value(&self, n: Node) -> Option<String> {
        let k = n.kind();
        if matches!(k, "binary_expression" | "binary_operator") {
            let l = n.child_by_field_name("left")?;
            let r = n.child_by_field_name("right")?;
            let a = self.url_value(l).unwrap_or_else(|| ":p".into());
            let b = self.url_value(r).unwrap_or_else(|| ":p".into());
            if a == ":p" && b == ":p" {
                return None;
            }
            return Some(format!("{a}{b}"));
        }
        if k == "parenthesized_expression" {
            return n.named_child(0).and_then(|c| self.url_value(c));
        }
        let is_str = matches!(
            k,
            "string" | "template_string" | "interpreted_string_literal" | "raw_string_literal"
                | "string_literal" | "encapsed_string" | "concatenated_string"
        );
        if !is_str {
            return None;
        }
        let mut t = self.text(n).to_string();
        if k == "template_string" {
            t = self.r.tpl.replace_all(&t, ":p").to_string();
        } else if k == "encapsed_string" {
            t = self.r.php_var.replace_all(&t, ":p").to_string();
        } else if self.lang == Lang::Py && t.trim_start_matches(|c: char| c.is_ascii_alphabetic()).len() < t.len() {
            let pre: String = t.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
            if pre.to_lowercase().contains('f') {
                t = self.r.py_brace.replace_all(&t, ":p").to_string();
            }
        }
        let t = t.trim_start_matches(|c: char| c.is_ascii_alphabetic() && self.lang == Lang::Py);
        let t = t.trim_matches(|c| c == '"' || c == '\'' || c == '`');
        Some(t.to_string())
    }

    fn push_def(&mut self, n: Node, name: String, kind: &'static str, parent: &str) -> usize {
        let idx = self.facts.defs.len();
        let sig = first_line_sig(self.text(n));
        self.facts.defs.push(Def {
            name,
            kind,
            parent: parent.to_string(),
            line: self.line(n),
            end: self.end(n),
            sig,
        });
        self.node_def.insert(n.id(), idx);
        idx
    }

    fn walk(&mut self, root: Node<'a>, ctx: usize) {
        let mut stack: Vec<(Node<'a>, usize, std::rc::Rc<str>)> = vec![(root, ctx, std::rc::Rc::from(""))];
        while let Some((node, mut ctx, mut class)) = stack.pop() {
            self.on_node(node, ctx, &class);
            if let Some(c) = self.class_of(node) {
                if node.kind() != "impl_item" {
                    ctx = self.push_def(node, c.clone(), "class", "");
                }
                class = std::rc::Rc::from(c);
            } else if let Some((name, kind)) = self.def_of(node, &class) {
                let mut parent = if kind == "method" { class.to_string() } else { String::new() };
                // export const authApi = { login: () => ... }  ->  authApi.login
                if matches!(node.kind(), "pair" | "method_definition") {
                    if let Some(owner) = node.parent().filter(|p| p.kind() == "object").and_then(|o| o.parent()).filter(|v| v.kind() == "variable_declarator") {
                        if let Some(nm) = self.field_text(owner, "name") {
                            parent = nm;
                        }
                    }
                }
                ctx = self.push_def(node, name, kind, &parent);
                if self.lang == Lang::Rs && node.kind() == "function_item" {
                    self.rust_attrs(node, ctx);
                }
            }
            let mut cur = node.walk();
            let kids: Vec<Node> = node.children(&mut cur).collect();
            for k in kids.into_iter().rev() {
                stack.push((k, ctx, class.clone()));
            }
        }
    }

    fn class_of(&self, n: Node) -> Option<String> {
        let k = n.kind();
        let named = match self.lang {
            Lang::Js | Lang::Ts | Lang::Tsx => matches!(k, "class_declaration" | "abstract_class_declaration" | "class"),
            Lang::Php => matches!(k, "class_declaration" | "trait_declaration" | "interface_declaration" | "enum_declaration"),
            Lang::Py => k == "class_definition",
            Lang::Rs => {
                if k == "impl_item" {
                    let t = self.field_text(n, "type")?;
                    return Some(t.split('<').next().unwrap_or(&t).trim().to_string());
                }
                matches!(k, "trait_item" | "struct_item" | "enum_item")
            }
            Lang::Go => {
                if k == "type_spec" && n.child_by_field_name("type").map(|t| t.kind() == "struct_type").unwrap_or(false) {
                    return self.field_text(n, "name");
                }
                false
            }
        };
        if named {
            self.field_text(n, "name")
        } else {
            None
        }
    }

    fn def_of(&self, n: Node, class: &str) -> Option<(String, &'static str)> {
        if let Some(label) = self.forced.get(&n.id()) {
            return Some((label.clone(), "handler"));
        }
        let k = n.kind();
        let method_or_fn = if class.is_empty() { "function" } else { "method" };
        match self.lang {
            Lang::Js | Lang::Ts | Lang::Tsx => match k {
                "function_declaration" | "generator_function_declaration" => Some((self.field_text(n, "name")?, "function")),
                "method_definition" => Some((self.field_text(n, "name")?, "method")),
                "variable_declarator" => {
                    let v = n.child_by_field_name("value")?;
                    is_fn_literal(v.kind()).then_some(())?;
                    Some((self.field_text(n, "name")?, "function"))
                }
                "pair" => {
                    let v = n.child_by_field_name("value")?;
                    is_fn_literal(v.kind()).then_some(())?;
                    let key = self.field_text(n, "key")?;
                    Some((key.trim_matches(|c| c == '"' || c == '\'').to_string(), "function"))
                }
                "assignment_expression" => {
                    let v = n.child_by_field_name("right")?;
                    is_fn_literal(v.kind()).then_some(())?;
                    let l = n.child_by_field_name("left")?;
                    let name = match l.kind() {
                        "member_expression" => self.field_text(l, "property")?,
                        "identifier" => self.text(l).to_string(),
                        _ => return None,
                    };
                    Some((name, "function"))
                }
                "field_definition" | "public_field_definition" => {
                    let v = n.child_by_field_name("value")?;
                    is_fn_literal(v.kind()).then_some(())?;
                    let name = self.field_text(n, "property").or_else(|| self.field_text(n, "name"))?;
                    Some((name, "method"))
                }
                _ => None,
            },
            Lang::Php => match k {
                "function_definition" => Some((self.field_text(n, "name")?, "function")),
                "method_declaration" => Some((self.field_text(n, "name")?, "method")),
                _ => None,
            },
            Lang::Py => match k {
                "function_definition" => {
                    let mut p = n.parent();
                    if p.map(|x| x.kind() == "decorated_definition").unwrap_or(false) {
                        p = p.and_then(|x| x.parent());
                    }
                    let in_class = p
                        .and_then(|b| b.parent())
                        .map(|c| c.kind() == "class_definition")
                        .unwrap_or(false);
                    Some((self.field_text(n, "name")?, if in_class { "method" } else { "function" }))
                }
                _ => None,
            },
            Lang::Go => match k {
                "function_declaration" => Some((self.field_text(n, "name")?, "function")),
                "method_declaration" => Some((self.field_text(n, "name")?, "method")),
                _ => None,
            },
            Lang::Rs => match k {
                "function_item" => Some((self.field_text(n, "name")?, method_or_fn)),
                _ => None,
            },
        }
    }

    /// The receiver type of a Go method: `func (s *Server) Login()` -> Server.
    fn go_receiver(&self, n: Node) -> String {
        let t = self.field_text(n, "receiver").unwrap_or_default();
        let t = t.trim_matches(|c| c == '(' || c == ')').trim();
        let ty = t.rsplit([' ', '*']).next().unwrap_or("");
        ty.split('[').next().unwrap_or("").to_string()
    }

    fn on_node(&mut self, n: Node<'a>, ctx: usize, _class: &str) {
        let k = n.kind();
        match (self.lang, k) {
            (Lang::Js | Lang::Ts | Lang::Tsx, "call_expression") => {
                let Some(f) = n.child_by_field_name("function") else { return };
                let (name, qual) = match f.kind() {
                    "identifier" => (self.text(f).to_string(), String::new()),
                    "member_expression" => (
                        self.field_text(f, "property").unwrap_or_default(),
                        self.field_text(f, "object").unwrap_or_default(),
                    ),
                    _ => return,
                };
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, &qual, &args, false);
            }
            (Lang::Js | Lang::Ts | Lang::Tsx, "new_expression") => {
                if let Some(c) = n.child_by_field_name("constructor") {
                    let name = qual_last(self.text(c));
                    self.raw(ctx, n, name, String::new(), true);
                }
            }
            (Lang::Js | Lang::Ts | Lang::Tsx, "pair") => {
                if let Some(v) = n.child_by_field_name("value") {
                    if v.kind() == "member_expression" || (v.kind() == "identifier" && self.text(v) != "undefined") {
                        let name = qual_last(self.text(v));
                        let qual = if v.kind() == "member_expression" { self.field_text(v, "object").unwrap_or_default() } else { String::new() };
                        let key = self.field_text(n, "key").unwrap_or_default();
                        // only values in callback-looking keys, not data
                        if key.starts_with("on") || key.ends_with("Fn") || key.ends_with("fn") || key.contains("handler") || key.contains("callback") || key.contains("action") {
                            self.raw(ctx, n, name, qual, false);
                        }
                    }
                }
            }
            (Lang::Js | Lang::Ts | Lang::Tsx, "jsx_attribute") => {
                // onClick={login} / onSubmit={this.save}
                let mut cur = n.walk();
                let kids: Vec<Node> = n.named_children(&mut cur).collect();
                if kids.len() == 2 && self.text(kids[0]).starts_with("on") && kids[1].kind() == "jsx_expression" {
                    if let Some(e) = kids[1].named_child(0) {
                        if matches!(e.kind(), "identifier" | "member_expression") {
                            let name = qual_last(self.text(e));
                            self.raw(ctx, n, name, String::new(), false);
                        }
                    }
                }
            }
            (Lang::Php, "function_call_expression") => {
                let Some(f) = n.child_by_field_name("function") else { return };
                if !matches!(f.kind(), "name" | "qualified_name") {
                    return;
                }
                let name = qual_last(self.text(f));
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, "", &args, false);
            }
            (Lang::Php, "member_call_expression" | "nullsafe_member_call_expression" | "scoped_call_expression") => {
                let Some(name) = self.field_text(n, "name") else { return };
                let qual = self
                    .field_text(n, "object")
                    .or_else(|| self.field_text(n, "scope"))
                    .unwrap_or_default();
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, &qual, &args, false);
            }
            (Lang::Php, "object_creation_expression") => {
                let mut cur = n.walk();
                let c = n
                    .named_children(&mut cur)
                    .find(|c| matches!(c.kind(), "name" | "qualified_name"));
                if let Some(c) = c {
                    let name = qual_last(self.text(c));
                    self.raw(ctx, n, name, String::new(), true);
                }
            }
            (Lang::Php, "include_expression" | "include_once_expression" | "require_expression" | "require_once_expression") => {
                if let Some(c) = n.named_child(0) {
                    if let Some(u) = self.url_value(c) {
                        let spec = u.replace(":p", "");
                        let line = self.line(n);
                        self.facts.includes.push((spec, line));
                    }
                }
            }
            (Lang::Go, "call_expression") => {
                let Some(f) = n.child_by_field_name("function") else { return };
                let (name, qual) = match f.kind() {
                    "identifier" => (self.text(f).to_string(), String::new()),
                    "selector_expression" => (
                        self.field_text(f, "field").unwrap_or_default(),
                        self.field_text(f, "operand").unwrap_or_default(),
                    ),
                    _ => return,
                };
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, &qual, &args, false);
            }
            (Lang::Py, "call") => {
                let Some(f) = n.child_by_field_name("function") else { return };
                let (name, qual) = match f.kind() {
                    "identifier" => (self.text(f).to_string(), String::new()),
                    "attribute" => (
                        self.field_text(f, "attribute").unwrap_or_default(),
                        self.field_text(f, "object").unwrap_or_default(),
                    ),
                    _ => return,
                };
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, &qual, &args, false);
            }
            (Lang::Py, "decorated_definition") => self.py_decorators(n, ctx),
            (Lang::Rs, "call_expression") => {
                let Some(mut f) = n.child_by_field_name("function") else { return };
                if f.kind() == "generic_function" {
                    if let Some(g) = f.child_by_field_name("function") {
                        f = g;
                    }
                }
                let (name, qual) = match f.kind() {
                    "identifier" => (self.text(f).to_string(), String::new()),
                    "field_expression" => (
                        self.field_text(f, "field").unwrap_or_default(),
                        self.field_text(f, "value").unwrap_or_default(),
                    ),
                    "scoped_identifier" => (
                        self.field_text(f, "name").unwrap_or_default(),
                        self.field_text(f, "path").unwrap_or_default(),
                    ),
                    _ => return,
                };
                let args = self.args(n.child_by_field_name("arguments"));
                self.call(ctx, n, &name, &qual, &args, false);
            }
            _ => {}
        }
    }

    fn raw(&mut self, ctx: usize, n: Node, name: String, qual: String, new: bool) {
        if name.is_empty() {
            return;
        }
        let line = self.line(n);
        self.facts.calls.push(RawCall { from: ctx, name, qual, line, new });
    }

    fn req(&mut self, ctx: usize, n: Node, method: &str, url: String, invoke: bool) {
        let line = self.line(n);
        self.facts.reqs.push(ClientReq { from: ctx, method: method.to_uppercase(), url, line, invoke });
    }

    fn route(&mut self, ctx: usize, n: Node, method: &str, path: String, handler: Handler) {
        let line = self.line(n);
        let at = n.start_byte();
        let mut pre: Vec<&(usize, usize, String)> = self.prefixes.iter().filter(|(a, b, _)| *a <= at && at < *b).collect();
        pre.sort_by_key(|p| p.0);
        let path = if pre.is_empty() {
            path
        } else {
            let mut full = String::new();
            for p in pre.iter().map(|p| p.2.as_str()).chain(std::iter::once(path.as_str())) {
                let p = p.trim_matches('/');
                if !p.is_empty() {
                    full.push('/');
                    full.push_str(p);
                }
            }
            if full.is_empty() { "/".into() } else { full }
        };
        self.facts.routes.push(Route { from: ctx, method: method.to_uppercase(), path, line, handler, invoke: false });
    }

    fn handler_of(&mut self, h: Node<'a>, label: &str) -> Handler {
        let k = h.kind();
        if is_fn_literal(k) {
            self.forced.insert(h.id(), label.to_string());
            return Handler::Node(h.id());
        }
        let t = self.text(h);
        match k {
            "identifier" | "name" => Handler::Named { name: t.to_string(), qual: String::new() },
            "member_expression" | "selector_expression" | "attribute" | "field_expression" | "scoped_identifier" => {
                let name = qual_last(t);
                let qual = t[..t.len().saturating_sub(name.len())]
                    .trim_end_matches(['.', ':', '>', '-'])
                    .to_string();
                Handler::Named { name, qual }
            }
            "array_creation_expression" | "array" => {
                if let Some(c) = self.r.php_arr.captures(t) {
                    return Handler::Named { name: c[2].to_string(), qual: qual_last(&c[1]) };
                }
                Handler::Here
            }
            "string" | "encapsed_string" => {
                let s = t.trim_matches(|c| c == '"' || c == '\'');
                if let Some((c, m)) = s.split_once('@').or_else(|| s.split_once("::")).or_else(|| s.split_once(':')) {
                    return Handler::Named { name: m.to_string(), qual: qual_last(c) };
                }
                Handler::Named { name: s.to_string(), qual: String::new() }
            }
            "call_expression" | "call" => {
                let args = self.args(h.child_by_field_name("arguments"));
                match args.last() {
                    Some(a) => self.handler_of(*a, label),
                    None => Handler::Here,
                }
            }
            _ => Handler::Here,
        }
    }

    /// Recognizes requests from the front and route registrations in the back.
    fn call(&mut self, ctx: usize, n: Node<'a>, name: &str, qual: &str, args: &[Node<'a>], new: bool) {
        self.raw(ctx, n, name.to_string(), qual.to_string(), new);
        let lname = name.to_lowercase();
        let q = qual_last(qual);
        let ql = q.to_lowercase();
        let first = args.first().and_then(|a| self.url_value(*a));

        // route groups: r.Route("/x", func(r) {...}), r.Group("/x", ...), Route::prefix('x')->group(fn), app.use('/x', router)
        if let Some(last) = args.last().filter(|a| is_fn_literal(a.kind())) {
            let pre = if matches!(name, "Route" | "Group" | "group" | "Mount" | "prefix" | "scope" | "register") {
                first.clone().filter(|p| !p.contains(' ')).or_else(|| {
                    self.r.group_prefix.captures(qual).map(|c| c[1].to_string())
                })
            } else {
                None
            };
            if let Some(p) = pre {
                self.prefixes.push((last.start_byte(), last.end_byte(), p));
            }
        }
        // a project wrapper: api('POST', '/x'), request('GET', url)
        if args.len() >= 2 && !matches!(self.lang, Lang::Go | Lang::Rs) {
            if let (Some(m), Some(u)) = (first.as_ref(), self.url_value(args[1])) {
                if matches!(m.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD") && (u.starts_with('/') || u.starts_with("http") || u.starts_with(":p")) {
                    self.req(ctx, n, m, u, false);
                    return;
                }
            }
        }
        // apiGet('/x'), httpPost('/x'), fetchJson('/x'), request('/x')
        if matches!(self.lang, Lang::Js | Lang::Ts | Lang::Tsx) && qual.is_empty() {
            if let Some(c) = self.r.wrapper.captures(name) {
                if let Some(u) = first.as_ref().filter(|u| u.starts_with('/') || u.starts_with("http") || u.starts_with(":p/")) {
                    let m = c.get(1).map(|m| m.as_str().to_uppercase()).unwrap_or_else(|| {
                        let rest: String = args.iter().skip(1).map(|a| self.text(*a)).collect::<Vec<_>>().join(" ");
                        self.r.method_kw.captures(&rest).map(|c| c[1].to_uppercase()).unwrap_or_else(|| "ANY".into())
                    });
                    let m = if m == "DEL" { "DELETE".to_string() } else { m };
                    self.req(ctx, n, &m, u.clone(), false);
                    return;
                }
            }
        }
        let args_text = || -> String { args.iter().skip(1).map(|a| self.text(*a)).collect::<Vec<_>>().join(" ") };

        match self.lang {
            Lang::Js | Lang::Ts | Lang::Tsx => {
                if name == "invoke" {
                    if let Some(c) = first.filter(|s| !s.is_empty() && !s.contains('/') && !s.contains(' ')) {
                        self.req(ctx, n, "INVOKE", c, true);
                    }
                    return;
                }
                if qual.is_empty() && matches!(name, "fetch" | "$fetch" | "useFetch" | "ofetch" | "ky" | "got" | "superagent") {
                    if let Some(u) = first {
                        let m = self.r.method_kw.captures(&args_text()).map(|c| c[1].to_string()).unwrap_or_else(|| "GET".into());
                        self.req(ctx, n, &m, u, false);
                    }
                    return;
                }
                let jq = qual == "$" || qual == "jQuery";
                if (qual.is_empty() && name == "axios") || (jq && name == "ajax") {
                    let all: String = args.iter().map(|a| self.text(*a)).collect::<Vec<_>>().join(" ");
                    let url = first.or_else(|| {
                        self.r.url_kw.captures(&all).map(|c| {
                            let s = self.r.tpl.replace_all(&c[1], ":p").to_string();
                            s.trim_matches(|c| c == '"' || c == '\'' || c == '`').to_string()
                        })
                    });
                    if let Some(u) = url {
                        let m = self.r.method_kw.captures(&all).map(|c| c[1].to_string()).unwrap_or_else(|| "GET".into());
                        self.req(ctx, n, &m, u, false);
                    }
                    return;
                }
                if jq && matches!(name, "get" | "post" | "getJSON" | "load") {
                    if let Some(u) = first {
                        self.req(ctx, n, if name == "post" { "POST" } else { "GET" }, u, false);
                    }
                    return;
                }
                let verb = VERBS.contains(&lname.as_str()) || matches!(lname.as_str(), "all" | "use" | "route");
                let Some(path) = first else { return };
                const SERVER: &[&str] = &["app", "router", "server", "fastify", "routes", "route", "r", "express", "hono", "srv", "apirouter", "api_router", "v1", "v2", "group", "admin", "auth", "public", "private", "protected"];
                if verb && lname != "use" && !self.frontend && SERVER.contains(&ql.as_str()) && args.len() >= 2 && path.starts_with('/') {
                    let h = *args.last().unwrap();
                    let method = if matches!(lname.as_str(), "all" | "route") { "ANY".to_string() } else { lname.clone() };
                    let handler = self.handler_of(h, &format!("{} {}", method.to_uppercase(), path));
                    self.route(ctx, n, &method, path, handler);
                    return;
                }
                if (VERBS.contains(&lname.as_str()) || lname == "request")
                    && (self.r.client_q.is_match(qual) || path.starts_with('/') || path.starts_with("http"))
                        && !path.is_empty() && !path.contains(' ') {
                            let m = if lname == "request" { "GET".to_string() } else { lname };
                            self.req(ctx, n, &m, path, false);
                        }
            }
            Lang::Php => {
                let Some(path) = first else { return };
                let verb = VERBS.contains(&lname.as_str()) || matches!(lname.as_str(), "any" | "match" | "map" | "match_" | "resource");
                const SERVER: &[&str] = &["route", "router", "app", "r", "routes", "group", "rutas", "ruta", "enrutador"];
                if verb && SERVER.contains(&ql.as_str()) {
                    let method = if matches!(lname.as_str(), "any" | "match" | "map") { "ANY".to_string() } else { lname.clone() };
                    let label = format!("{} {}", method.to_uppercase(), path);
                    let handler = match args.get(1) {
                        Some(h) => self.handler_of(*h, &label),
                        None => Handler::Here,
                    };
                    self.route(ctx, n, &method, path, handler);
                    return;
                }
                if (VERBS.contains(&lname.as_str()) || lname == "request") && self.r.client_q.is_match(qual) && (path.contains('/') || path.starts_with("http")) {
                    self.req(ctx, n, &lname, path, false);
                }
            }
            Lang::Go => {
                if ql == "http" && matches!(name, "Get" | "Post" | "Head" | "PostForm") {
                    if let Some(u) = first {
                        self.req(ctx, n, &lname, u, false);
                    }
                    return;
                }
                if ql == "http" && (name == "NewRequest" || name == "NewRequestWithContext") {
                    let off = if name == "NewRequest" { 0 } else { 1 };
                    // the method is "POST" or the constant http.MethodPost
                    let m = args.get(off).map(|a| {
                        self.url_value(*a).unwrap_or_else(|| {
                            let t = qual_last(self.text(*a));
                            t.strip_prefix("Method").map(|x| x.to_uppercase()).unwrap_or_else(|| "GET".into())
                        })
                    }).unwrap_or_else(|| "GET".into());
                    if let Some(u) = args.get(off + 1).and_then(|a| self.url_value(*a)) {
                        self.req(ctx, n, &m, u, false);
                    }
                    return;
                }
                const GO_SERVER: &[&str] = &[
                    "Handle", "HandleFunc", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "Any",
                    "Get", "Post", "Put", "Patch", "Delete", "Head", "Options", "All", "Add", "Match",
                ];
                let Some(path) = first else { return };
                if GO_SERVER.contains(&name) && args.len() >= 2 && (path.starts_with('/') || path.contains(" /")) {
                    let (method, path) = if matches!(name, "Handle" | "HandleFunc" | "Any" | "All" | "Add" | "Match") {
                        match path.split_once(' ') {
                            Some((m, p)) if m.chars().all(|c| c.is_ascii_uppercase()) => (m.to_string(), p.trim().to_string()),
                            _ => ("ANY".to_string(), path),
                        }
                    } else {
                        (name.to_uppercase(), path)
                    };
                    let label = format!("{method} {path}");
                    let h = *args.last().unwrap();
                    let handler = self.handler_of(h, &label);
                    self.route(ctx, n, &method, path, handler);
                }
            }
            Lang::Py => {
                let Some(path) = first else { return };
                if qual.is_empty() && matches!(name, "path" | "re_path" | "url") && args.len() >= 2 {
                    let p = path.trim_start_matches('^').trim_end_matches('$').to_string();
                    let label = format!("ANY {p}");
                    let handler = self.handler_of(args[1], &label);
                    self.route(ctx, n, "ANY", p, handler);
                    return;
                }
                if (VERBS.contains(&lname.as_str()) || lname == "request") && self.r.client_q.is_match(qual) && (path.contains('/') || path.starts_with("http")) {
                    self.req(ctx, n, &lname, path, false);
                }
            }
            Lang::Rs => {
                if name == "route" && args.len() >= 2 {
                    let Some(path) = first else { return };
                    // axum: .route("/x", get(h).post(h2))
                    let mut stack = vec![args[1]];
                    while let Some(x) = stack.pop() {
                        if x.kind() == "call_expression" {
                            let f = x.child_by_field_name("function");
                            let vname = f.map(|f| match f.kind() {
                                "field_expression" => self.field_text(f, "field").unwrap_or_default(),
                                _ => qual_last(self.text(f)),
                            });
                            if let Some(v) = vname.filter(|v| VERBS.contains(&v.as_str()) || v == "any") {
                                let a = self.args(x.child_by_field_name("arguments"));
                                if let Some(h) = a.first() {
                                    let m = if v == "any" { "ANY".to_string() } else { v.clone() };
                                    let label = format!("{} {}", m.to_uppercase(), path);
                                    let handler = self.handler_of(*h, &label);
                                    self.route(ctx, n, &m, path.clone(), handler);
                                }
                            }
                        }
                        let mut cur = x.walk();
                        stack.extend(x.named_children(&mut cur));
                    }
                    return;
                }
                if VERBS.contains(&lname.as_str()) && (ql.contains("client") || ql == "reqwest") {
                    if let Some(u) = first {
                        self.req(ctx, n, &lname, u, false);
                    }
                }
            }
        }
    }

    fn py_decorators(&mut self, n: Node<'a>, _ctx: usize) {
        let Some(def) = n.child_by_field_name("definition") else { return };
        let Some(fname) = self.field_text(def, "name") else { return };
        let mut cur = n.walk();
        let decos: Vec<Node> = n.named_children(&mut cur).filter(|c| c.kind() == "decorator").collect();
        for d in decos {
            let Some(call) = d.named_child(0).filter(|c| c.kind() == "call") else { continue };
            let Some(f) = call.child_by_field_name("function").filter(|f| f.kind() == "attribute") else { continue };
            let attr = self.field_text(f, "attribute").unwrap_or_default();
            let args = self.args(call.child_by_field_name("arguments"));
            let Some(path) = args.first().and_then(|a| self.url_value(*a)) else { continue };
            let method = match attr.as_str() {
                "route" | "api_route" | "add_api_route" => self
                    .r
                    .py_methods
                    .captures(self.text(call))
                    .map(|c| c[1].to_string())
                    .unwrap_or_else(|| if attr == "route" { "GET".into() } else { "ANY".into() }),
                a if VERBS.contains(&a) || a == "websocket" => a.to_string(),
                _ => continue,
            };
            let line = self.line(d);
            self.facts.routes.push(Route {
                from: 0,
                method: method.to_uppercase(),
                path,
                line,
                handler: Handler::Local(fname.clone()),
                invoke: false,
            });
        }
    }

    /// #[tauri::command] and actix/rocket #[get("/x")] on a Rust fn.
    fn rust_attrs(&mut self, f: Node, def: usize) {
        let mut sib = f.prev_sibling();
        while let Some(s) = sib {
            if s.kind() == "attribute_item" {
                let t = self.text(s);
                if t.contains("tauri::command") || t.trim() == "#[command]" {
                    let name = self.facts.defs[def].name.clone();
                    let line = self.line(s);
                    self.facts.routes.push(Route { from: def, method: "INVOKE".into(), path: name, line, handler: Handler::Def(def), invoke: true });
                } else if let Some(c) = self.r.rs_actix.captures(t) {
                    let line = self.line(s);
                    self.facts.routes.push(Route { from: def, method: c[1].to_uppercase(), path: c[2].to_string(), line, handler: Handler::Def(def), invoke: false });
                }
            } else if !s.kind().contains("comment") {
                break;
            }
            sib = s.prev_sibling();
        }
    }
}

fn line_of(src: &str, byte: usize) -> u32 {
    src[..byte.min(src.len())].bytes().filter(|b| *b == b'\n').count() as u32
}

/// Build output: Vite/webpack chunks with a content hash, bundles.
fn is_bundle(name: &str) -> bool {
    let stem = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(name);
    if stem.ends_with(".bundle") || stem.ends_with(".chunk") || stem.ends_with(".min") || stem.starts_with("chunk-") {
        return true;
    }
    // Vite: LoginPage-BZeACAhf.js / Page-aQCns-bQ.js (8 chars of base64url after a dash)
    let b = stem.as_bytes();
    if b.len() > 9 && b[b.len() - 9] == b'-' {
        let h = &stem[stem.len() - 8..];
        if h.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            && h.chars().any(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        {
            return true;
        }
    }
    // webpack: app.3f2a9c1b.js
    let last = stem.rsplit('.').next().unwrap_or("");
    last.len() >= 8 && last != stem && last.chars().all(|c| c.is_ascii_hexdigit()) && last.chars().any(|c| c.is_ascii_digit())
}

fn looks_minified(src: &str) -> bool {
    let lines = src.lines().count().max(1);
    src.len() > 30_000 && src.len() / lines > 300
}

fn extract(path: &Path, rel: &str, parsers: &mut Parsers, r: &Res) -> Option<Facts> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    let lang = lang_of(&ext)?;
    if matches!(lang, Lang::Js | Lang::Ts) && is_bundle(rel.rsplit('/').next().unwrap_or(rel)) {
        return None;
    }
    let src = std::fs::read_to_string(path).ok()?;
    if src.len() > MAX_BYTES || looks_minified(&src) {
        return None;
    }
    let name = rel.rsplit('/').next().unwrap_or(rel).to_string();
    let mut facts = Facts {
        file: rel.to_string(),
        lang: lang_name(lang),
        defs: vec![Def { name, kind: "file", parent: String::new(), line: 1, end: src.lines().count() as u32, sig: String::new() }],
        calls: vec![],
        reqs: vec![],
        routes: vec![],
        includes: vec![],
    };
    let frontend = matches!(ext.as_str(), "vue" | "svelte" | "jsx" | "tsx" | "html" | "htm")
        || rel.contains("frontend/")
        || rel.contains("/components/")
        || rel.contains("/pages/") && !rel.contains("/api/");

    // pieces of the file to parse: (language, code, line offset)
    let mut pieces: Vec<(Lang, String, u32)> = Vec::new();
    if matches!(ext.as_str(), "vue" | "svelte" | "html" | "htm" | "php") {
        if ext == "php" {
            pieces.push((Lang::Php, src.clone(), 0));
        }
        for c in r.script.captures_iter(&src) {
            let attrs = c.get(1).map(|m| m.as_str()).unwrap_or("");
            if attrs.contains("src=") || attrs.contains("json") || attrs.contains("text/template") {
                continue;
            }
            let body = c.get(2).unwrap();
            if body.as_str().contains("<?") {
                continue;
            }
            let l = if attrs.contains("\"ts\"") || attrs.contains("'ts'") {
                Lang::Ts
            } else if attrs.contains("tsx") {
                Lang::Tsx
            } else {
                Lang::Js
            };
            pieces.push((l, body.as_str().to_string(), line_of(&src, body.start())));
        }
        // template events: @click="save" / onclick="save()"
        let tpl_text = if ext == "vue" {
            r.template.captures(&src).and_then(|c| c.get(1)).map(|m| (m.as_str(), m.start()))
        } else {
            Some((src.as_str(), 0))
        };
        if let Some((t, base)) = tpl_text {
            for c in r.vue_on.captures_iter(t).chain(r.html_on.captures_iter(t)) {
                let m = c.get(1).unwrap();
                facts.calls.push(RawCall { from: 0, name: m.as_str().to_string(), qual: String::new(), line: line_of(&src, base + m.start()) + 1, new: false });
            }
        }
    } else {
        pieces.push((lang, src.clone(), 0));
    }
    // <form action="..."> in HTML, PHP and Vue
    if matches!(ext.as_str(), "vue" | "html" | "htm" | "php" | "svelte" | "jsx" | "tsx") {
        for c in r.form.captures_iter(&src) {
            let attrs = &c[1];
            let act = attrs.find("action").and_then(|i| {
                let rest = attrs[i + 6..].trim_start().strip_prefix('=')?.trim_start();
                let q = rest.chars().next()?;
                if q != '"' && q != '\'' {
                    return None;
                }
                rest[1..].find(q).map(|e| rest[1..1 + e].to_string())
            });
            if let Some(a) = act.filter(|a| !a.is_empty() && !a.starts_with('#') && !a.contains("<?")) {
                let m = r.form_method.captures(attrs).map(|m| m[1].to_uppercase()).unwrap_or_else(|| "GET".into());
                let line = line_of(&src, c.get(0).unwrap().start()) + 1;
                facts.reqs.push(ClientReq { from: 0, method: m, url: a, line, invoke: false });
            }
        }
    }

    for (l, code, offset) in pieces {
        let parser = parsers.get(l);
        let Some(tree) = parser.parse(&code, None) else { continue };
        let mut ex = Ex {
            src: code.as_bytes(),
            lang: l,
            offset,
            frontend,
            facts: &mut facts,
            forced: HashMap::new(),
            prefixes: Vec::new(),
            node_def: HashMap::new(),
            r,
        };
        ex.walk(tree.root_node(), 0);
        // Go methods: parent = receiver type
        if l == Lang::Go {
            let mut fixes = Vec::new();
            let mut stack = vec![tree.root_node()];
            while let Some(n) = stack.pop() {
                if n.kind() == "method_declaration" {
                    if let Some(d) = ex.node_def.get(&n.id()) {
                        fixes.push((*d, ex.go_receiver(n)));
                    }
                } else if n.kind() == "source_file" {
                    let mut cur = n.walk();
                    stack.extend(n.named_children(&mut cur));
                }
            }
            for (d, p) in fixes {
                ex.facts.defs[d].parent = p;
            }
        }
        // inline route handlers -> their def index
        let node_def = std::mem::take(&mut ex.node_def);
        for rt in ex.facts.routes.iter_mut() {
            if let Handler::Node(id) = rt.handler {
                rt.handler = node_def.get(&id).map(|d| Handler::Def(*d)).unwrap_or(Handler::Here);
            }
        }
    }

    // Next.js / Nuxt file-based API routes
    if matches!(lang, Lang::Js | Lang::Ts | Lang::Tsx) {
        if let Some(c) = r.next_api.captures(rel) {
            let path = format!("/{}", &c[1]).replace("[", ":").replace("]", "");
            let verb_fns: Vec<(usize, String)> = facts
                .defs
                .iter()
                .enumerate()
                .filter(|(_, d)| matches!(d.name.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE"))
                .map(|(i, d)| (i, d.name.clone()))
                .collect();
            if verb_fns.is_empty() {
                let m = c.get(2).map(|m| m.as_str().to_uppercase()).unwrap_or_else(|| "ANY".into());
                facts.routes.push(Route { from: 0, method: m, path, line: 1, handler: Handler::Def(0), invoke: false });
            } else {
                for (i, m) in verb_fns {
                    let line = facts.defs[i].line;
                    facts.routes.push(Route { from: i, method: m, path: path.clone(), line, handler: Handler::Def(i), invoke: false });
                }
            }
        }
    }
    Some(facts)
}

// ── Global resolution ───────────────────────────────────────────────────────


fn segs(url: &str) -> Vec<String> {
    let mut u = url.trim();
    if let Some(i) = u.find("://") {
        u = &u[i + 3..];
        u = u.find('/').map(|i| &u[i..]).unwrap_or("");
    }
    let u = u.split(['?', '#']).next().unwrap_or("");
    let mut out: Vec<String> = u
        .split('/')
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .map(|s| {
            if s.starts_with(':') || s.starts_with('{') || s.starts_with('<') || s.starts_with('*') || s.contains(":p") || s.starts_with('(') {
                "*".to_string()
            } else {
                s.to_lowercase()
            }
        })
        .collect();
    while out.first().map(|s| s == "*").unwrap_or(false) {
        out.remove(0);
    }
    out
}

/// How well a request path matches a route path (0 = no match).
fn path_score(c: &[String], r: &[String]) -> u32 {
    if c.is_empty() || r.is_empty() {
        return 0;
    }
    let n = c.len().min(r.len());
    let (ct, rt) = (&c[c.len() - n..], &r[r.len() - n..]);
    let mut lit = 0;
    for (a, b) in ct.iter().zip(rt) {
        if a == "*" || b == "*" {
            continue;
        }
        if a != b {
            return 0;
        }
        lit += 1;
    }
    if lit == 0 {
        return 0;
    }
    lit * 2 + if c.len() == r.len() { 10 } else { 0 }
}

fn stem(file: &str) -> &str {
    let name = file.rsplit('/').next().unwrap_or(file);
    name.split('.').next().unwrap_or(name)
}
fn dir_name(file: &str) -> &str {
    let mut it = file.rsplit('/');
    it.next();
    it.next().unwrap_or("")
}

// ── Call resolution ─────────────────────────────────────────────────────────

/// Names so generic (built-ins of every language) that guessing by name alone is noise.
const COMMON: &[&str] = &[
    "get", "set", "has", "add", "delete", "remove", "push", "pop", "shift", "map", "filter", "forEach", "find",
    "reduce", "some", "every", "includes", "indexOf", "join", "split", "replace", "trim", "slice", "splice",
    "concat", "sort", "keys", "values", "entries", "toString", "then", "catch", "finally", "post", "put",
    "patch", "request", "send", "emit", "on", "off", "once", "log", "error", "warn", "info", "debug",
    "addEventListener", "removeEventListener", "setItem", "getItem", "removeItem", "querySelector",
    "appendChild", "parse", "stringify", "format", "json", "text", "open", "close", "read", "write", "query",
    "execute", "exec", "prepare", "fetch", "fetchAll", "bind", "call", "apply", "init", "run", "start", "stop",
    "next", "update", "save", "create", "load", "reset", "clear", "show", "hide", "toggle", "render", "len",
    "append", "extend", "items", "copy", "test", "match", "resolve", "reject", "all", "count", "first", "last",
    "Error", "New", "String", "Println", "Printf", "Sprintf", "Errorf", "unwrap", "clone", "into", "from",
    "to_string", "iter", "collect", "new", "default", "lock", "insert", "contains", "is_empty", "len",
    "handle", "process", "validate", "value", "data", "use", "where", "select", "orderBy", "limit", "with",
    "__construct", "constructor", "setup", "mounted", "created", "destroy", "dispose", "focus", "blur",
    "scrollTo", "click", "submit", "assign", "round", "floor", "ceil", "max", "min", "abs", "random", "now",
];
const GLOBAL_RECV: &[&str] = &[
    "localStorage", "sessionStorage", "window", "document", "console", "Math", "JSON", "Object", "Array",
    "Promise", "Date", "Number", "String", "navigator", "location", "history", "Reflect", "Intl", "URL",
    "$router", "$route", "$q", "$t", "$emit", "$refs", "$nextTick", "i18n", "Notify", "Dialog", "Loading",
    "fmt", "os", "strings", "strconv", "errors", "time", "log", "json", "io", "bytes", "context", "sync",
    "sql", "filepath", "re", "sys", "math", "datetime", "logging", "np", "pd", "Vec", "String", "Ok", "Err",
    "Some", "Box", "Arc", "Rc", "Path", "PathBuf", "PDO", "DateTime", "Carbon", "Str", "Arr", "Log", "DB",
];

/// Calls never cross languages (except through HTTP / invoke): JS and TS are one family.
fn family(lang: &str) -> &str {
    if lang == "TypeScript" { "JavaScript" } else { lang }
}

#[derive(Default)]
struct Ix {
    by_name: HashMap<String, Vec<u32>>,
    by_file: HashMap<(String, String), Vec<u32>>,
    by_owner: HashMap<(String, String), Vec<u32>>,
    imports: HashMap<String, Vec<String>>,
}

/// Same folder tree first, then the most folder names in common
/// (subida_144/app/cds/api/controller is closer to app/cds/api/core than to app/crm/api/core).
fn closeness(a: &str, b: &str) -> usize {
    let da: Vec<&str> = a.split('/').collect();
    let db: Vec<&str> = b.split('/').collect();
    let prefix = da.iter().zip(&db).take_while(|(x, y)| x == y).count();
    let shared = da[..da.len().saturating_sub(1)].iter().filter(|x| db[..db.len().saturating_sub(1)].contains(x)).count();
    prefix * 1000 + shared
}
fn closest(symbols: &[Sym], from_file: &str, c: Vec<u32>) -> Vec<u32> {
    let best = c.iter().map(|i| closeness(from_file, &symbols[*i as usize].file)).max().unwrap_or(0);
    c.into_iter().filter(|i| closeness(from_file, &symbols[*i as usize].file) == best).collect()
}

/// Resolves a name called from symbol `from`; returns (targets, sure).
fn resolve(symbols: &[Sym], ix: &Ix, from: u32, name: &str, qual: &str, new: bool, php: bool) -> (Vec<u32>, bool) {
    let fs = &symbols[from as usize];
    let lname;
    let name = if php && !ix.by_name.contains_key(name) {
        lname = name.to_lowercase();
        lname.as_str()
    } else {
        name
    };
    let fam = family(&fs.lang);
    let ok = |i: &u32| {
        let s = &symbols[*i as usize];
        let k = s.kind.as_str();
        *i != from && family(&s.lang) == fam && if new { k == "class" } else { k != "class" }
    };
    let pick = |v: Option<&Vec<u32>>| -> Vec<u32> { v.map(|v| v.iter().copied().filter(|i| ok(i)).collect()).unwrap_or_default() };
    let q = qual_last(qual);
    let is_self = SELF_Q.contains(&qual.trim()) || SELF_Q.contains(&q.as_str());

    // 1. same file ($this->x(), self::x(), x())
    let same = pick(ix.by_file.get(&(fs.file.clone(), name.to_string())));
    if (is_self || q.is_empty())
        && !same.is_empty() {
            let mine: Vec<u32> = same.iter().copied().filter(|i| fs.kind != "method" || symbols[*i as usize].parent == fs.parent).collect();
            return (if mine.is_empty() { same } else { mine }, true);
        }
    // 2. Class::method, module.func, pkg.Func
    if !q.is_empty() && !is_self {
        let c = pick(ix.by_owner.get(&(q.to_lowercase(), name.to_string())));
        if !c.is_empty() {
            let mut c = closest(symbols, &fs.file, c);
            let sure = c.len() <= 2;
            c.truncate(3);
            return (c, sure);
        }
        if GLOBAL_RECV.contains(&q.as_str()) || GLOBAL_RECV.contains(&qual.trim()) {
            return (vec![], false);
        }
    }
    // 3. functions of the files this one imports / includes
    if let Some(imp) = ix.imports.get(&fs.file) {
        let mut c = Vec::new();
        for f in imp {
            c.extend(pick(ix.by_file.get(&(f.clone(), name.to_string()))));
        }
        if !c.is_empty() {
            return (c, true);
        }
    }
    // 4. only the name: guess the closest one, if it is not a generic name
    if COMMON.contains(&name) || name.chars().count() <= 2 {
        return (vec![], false);
    }
    let Some(all) = ix.by_name.get(name) else { return (vec![], false) };
    if all.len() > 60 {
        return (vec![], false);
    }
    let mut c: Vec<u32> = all.iter().copied().filter(|i| ok(i)).collect();
    if !q.is_empty() && !is_self {
        c.retain(|i| symbols[*i as usize].kind == "method");
    }
    if c.is_empty() {
        return (vec![], false);
    }
    let best = closest(symbols, &fs.file, c);
    if best.len() <= 2 {
        (best, false)
    } else {
        (vec![], false)
    }
}

pub fn build(root: &str) -> Result<CodeGraph, String> {
    let t0 = std::time::Instant::now();
    let fg = crate::tools::scan_files_graph(root, MAX_FILES)?;
    let root_p = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    let rels: Vec<String> = fg
        .nodes
        .iter()
        .filter(|n| Path::new(&n.id).extension().and_then(|e| e.to_str()).and_then(|e| lang_of(&e.to_lowercase())).is_some())
        .map(|n| n.id.clone())
        .collect();

    // parse in parallel
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 12);
    let chunk = rels.len().div_ceil(threads).max(1);
    let mut all: Vec<Facts> = Vec::new();
    std::thread::scope(|s| {
        let hs: Vec<_> = rels
            .chunks(chunk)
            .map(|part| {
                let root_p = &root_p;
                std::thread::Builder::new()
                    .stack_size(16 << 20)
                    .spawn_scoped(s, move || {
                        let r = res();
                        let mut ps = Parsers::new();
                        part.iter()
                            .filter_map(|rel| extract(&root_p.join(rel), rel, &mut ps, &r))
                            .collect::<Vec<_>>()
                    })
                    .expect("thread")
            })
            .collect();
        for h in hs {
            if let Ok(v) = h.join() {
                all.extend(v);
            }
        }
    });

    // symbols
    let mut symbols: Vec<Sym> = Vec::new();
    let mut base: Vec<u32> = Vec::with_capacity(all.len());
    let mut file_sym: HashMap<String, u32> = HashMap::new();
    for f in &all {
        base.push(symbols.len() as u32);
        file_sym.insert(f.file.clone(), symbols.len() as u32);
        for d in &f.defs {
            symbols.push(Sym {
                name: d.name.clone(),
                kind: d.kind.to_string(),
                file: f.file.clone(),
                line: d.line,
                end: d.end,
                lang: f.lang.to_string(),
                parent: d.parent.clone(),
                sig: d.sig.clone(),
            });
        }
    }
    let mut ix = Ix::default();
    for (i, s) in symbols.iter().enumerate() {
        if !matches!(s.kind.as_str(), "function" | "method" | "class") {
            continue;
        }
        let i = i as u32;
        let mut names = vec![s.name.clone()];
        if s.lang == "PHP" && s.name.to_lowercase() != s.name {
            names.push(s.name.to_lowercase());
        }
        for n in names {
            ix.by_name.entry(n.clone()).or_default().push(i);
            ix.by_file.entry((s.file.clone(), n.clone())).or_default().push(i);
            let mut owners = vec![stem(&s.file).to_lowercase(), dir_name(&s.file).to_lowercase()];
            if !s.parent.is_empty() {
                owners.push(s.parent.to_lowercase());
            }
            owners.sort();
            owners.dedup();
            for o in owners {
                ix.by_owner.entry((o, n.clone())).or_default().push(i);
            }
        }
    }
    for e in &fg.edges {
        ix.imports.entry(e.from.clone()).or_default().push(e.to.clone());
    }

    let mut calls: Vec<Call> = Vec::new();
    let mut seen: HashSet<(u32, u32, &'static str)> = HashSet::new();
    let mut push = |calls: &mut Vec<Call>, from: u32, to: u32, kind: &'static str, line: u32, sure: bool, label: String| {
        if from != to && seen.insert((from, to, kind)) {
            calls.push(Call { from, to, kind, line, sure, label });
        }
    };

    for (fi, f) in all.iter().enumerate() {
        let php = f.lang == "PHP";
        for c in &f.calls {
            let from = base[fi] + c.from as u32;
            let (tos, sure) = resolve(&symbols, &ix, from, &c.name, &c.qual, c.new, php);
            for to in tos {
                push(&mut calls, from, to, if c.new { "new" } else { "call" }, c.line, sure, String::new());
            }
        }
        // PHP include/require
        for (spec, line) in &f.includes {
            let spec = spec.trim_start_matches('/');
            let dir = Path::new(&f.file).parent().unwrap_or(Path::new(""));
            let cands = [dir.join(spec), PathBuf::from(spec)];
            for c in cands {
                let mut norm = PathBuf::new();
                for comp in c.components() {
                    match comp {
                        std::path::Component::ParentDir => {
                            norm.pop();
                        }
                        std::path::Component::CurDir => {}
                        o => norm.push(o),
                    }
                }
                let key = norm.to_string_lossy().replace('\\', "/");
                if let Some(t) = file_sym.get(&key) {
                    push(&mut calls, base[fi], *t, "include", *line, true, String::new());
                    break;
                }
            }
        }
    }

    // routes -> symbols
    struct RouteSym {
        sym: u32,
        method: String,
        segs: Vec<String>,
        name: String,
        invoke: bool,
        file: String,
    }
    let mut routes: Vec<RouteSym> = Vec::new();
    for (fi, f) in all.iter().enumerate() {
        for r in &f.routes {
            let from = base[fi] + r.from as u32;
            let target: Vec<u32> = match &r.handler {
                Handler::Def(d) => vec![base[fi] + *d as u32],
                Handler::Here | Handler::Node(_) => vec![from],
                Handler::Local(n) => f.defs.iter().rposition(|d| &d.name == n).map(|d| base[fi] + d as u32).into_iter().collect(),
                Handler::Named { name, qual } => {
                    let (t, _) = resolve(&symbols, &ix, from, name, qual, false, f.lang == "PHP");
                    if t.is_empty() {
                        vec![from]
                    } else {
                        t
                    }
                }
            };
            let label = if r.invoke { format!("invoke {}", r.path) } else { format!("{} {}", r.method, r.path) };
            let sym = symbols.len() as u32;
            symbols.push(Sym {
                name: label.clone(),
                kind: "route".into(),
                file: f.file.clone(),
                line: r.line,
                end: r.line,
                lang: f.lang.to_string(),
                parent: String::new(),
                sig: String::new(),
            });
            for t in target {
                push(&mut calls, sym, t, "route", r.line, true, String::new());
            }
            routes.push(RouteSym { sym, method: r.method.clone(), segs: segs(&r.path), name: r.path.clone(), invoke: r.invoke, file: f.file.clone() });
        }
    }

    // client requests -> routes, files or external endpoints
    let mut endpoints: HashMap<String, u32> = HashMap::new();
    for (fi, f) in all.iter().enumerate() {
        for q in &f.reqs {
            let from = base[fi] + q.from as u32;
            let label = if q.invoke { format!("invoke {}", q.url) } else { format!("{} {}", q.method, q.url) };
            if q.invoke {
                let c: Vec<u32> = routes.iter().filter(|r| r.invoke && r.name == q.url).map(|r| r.sym).collect();
                for to in &c {
                    push(&mut calls, from, *to, "invoke", q.line, true, label.clone());
                }
                if !c.is_empty() {
                    continue;
                }
            } else {
                let cs = segs(&q.url);
                let mut best: Vec<(u32, usize)> = Vec::new();
                let mut best_score = 0;
                for r in routes.iter().filter(|r| !r.invoke) {
                    if r.method != "ANY" && q.method != "ANY" && r.method != q.method {
                        continue;
                    }
                    let mut s = path_score(&cs, &r.segs);
                    if s == 0 {
                        continue;
                    }
                    if r.method == q.method {
                        s += 1;
                    }
                    let prox = closeness(&f.file, &r.file);
                    if s > best_score {
                        best_score = s;
                        best.clear();
                    }
                    if s == best_score {
                        best.push((r.sym, prox));
                    }
                }
                if !best.is_empty() {
                    let top = best.iter().map(|b| b.1).max().unwrap_or(0);
                    let chosen: Vec<u32> = best.iter().filter(|b| b.1 == top).map(|b| b.0).collect();
                    let sure = chosen.len() == 1;
                    if chosen.len() <= 4 {
                        for to in chosen {
                            push(&mut calls, from, to, "http", q.line, sure, label.clone());
                        }
                        continue;
                    }
                }
                // a server file: fetch('api/login.php')
                if let Some(last) = cs.last() {
                    if last.contains('.') && !last.ends_with(".json") && !last.ends_with(".js") {
                        let tail = cs.join("/");
                        let c: Vec<u32> = file_sym
                            .iter()
                            .filter(|(p, _)| p.to_lowercase().ends_with(&tail))
                            .map(|(_, s)| *s)
                            .collect();
                        if !c.is_empty() {
                            let c = closest(&symbols, &f.file, c);
                            let sure = c.len() == 1;
                            for to in c.into_iter().take(3) {
                                push(&mut calls, from, to, "http", q.line, sure, label.clone());
                            }
                            continue;
                        }
                    }
                }
            }
            // nothing in the project answers it: an endpoint node, one per URL
            let key = label.clone();
            let ep = *endpoints.entry(key.clone()).or_insert_with(|| {
                symbols.push(Sym {
                    name: key.clone(),
                    kind: "endpoint".into(),
                    file: String::new(),
                    line: 0,
                    end: 0,
                    lang: String::new(),
                    parent: String::new(),
                    sig: String::new(),
                });
                symbols.len() as u32 - 1
            });
            push(&mut calls, from, ep, if q.invoke { "invoke" } else { "http" }, q.line, false, label);
        }
    }

    Ok(CodeGraph {
        framework: fg.framework,
        files: all.len(),
        truncated: fg.truncated,
        symbols,
        calls,
        ms: t0.elapsed().as_millis(),
    })
}

// ── In-memory graph and queries ─────────────────────────────────────────────
// The whole graph of a big project is tens of MB: it stays here and the view
// asks for search results and the neighbourhood of one symbol.

struct Stored {
    g: CodeGraph,
    out: Vec<Vec<u32>>,
    inn: Vec<Vec<u32>>,
}
static GRAPHS: once_cell::sync::Lazy<std::sync::Mutex<HashMap<String, std::sync::Arc<Stored>>>> =
    once_cell::sync::Lazy::new(|| std::sync::Mutex::new(HashMap::new()));

fn stored(root: &str) -> Result<std::sync::Arc<Stored>, String> {
    GRAPHS
        .lock()
        .map_err(|e| e.to_string())?
        .get(root)
        .cloned()
        .ok_or_else(|| "Analizá el proyecto primero".to_string())
}

#[derive(Serialize)]
pub struct Summary {
    pub framework: String,
    pub files: usize,
    pub symbols: usize,
    pub calls: usize,
    pub routes: usize,
    pub endpoints: usize,
    pub truncated: bool,
    pub ms: u128,
    pub langs: Vec<(String, usize)>,
}

#[derive(Serialize, Clone)]
pub struct Hit {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub file: String,
    pub line: u32,
    pub end: u32,
    pub lang: String,
    pub parent: String,
    pub sig: String,
    pub ins: usize,
    pub outs: usize,
}
fn hit(st: &Stored, i: u32) -> Hit {
    let s = &st.g.symbols[i as usize];
    Hit {
        id: i,
        name: s.name.clone(),
        kind: s.kind.clone(),
        file: s.file.clone(),
        line: s.line,
        end: s.end,
        lang: s.lang.clone(),
        parent: s.parent.clone(),
        sig: s.sig.clone(),
        ins: st.inn[i as usize].len(),
        outs: st.out[i as usize].len(),
    }
}

/// Function-level graph of the project (see the module comment). Keeps it in memory.
#[tauri::command]
pub async fn scan_code_graph(root: String) -> Result<Summary, String> {
    let r = root.clone();
    let g = tokio::task::spawn_blocking(move || build(&r)).await.map_err(|e| e.to_string())??;
    let n = g.symbols.len();
    let mut out = vec![Vec::new(); n];
    let mut inn = vec![Vec::new(); n];
    for (ci, c) in g.calls.iter().enumerate() {
        out[c.from as usize].push(ci as u32);
        inn[c.to as usize].push(ci as u32);
    }
    let mut langs: HashMap<String, usize> = HashMap::new();
    for s in g.symbols.iter().filter(|s| s.kind == "file") {
        *langs.entry(s.lang.clone()).or_default() += 1;
    }
    let mut langs: Vec<(String, usize)> = langs.into_iter().collect();
    langs.sort_by_key(|l| std::cmp::Reverse(l.1));
    let sum = Summary {
        framework: g.framework.clone(),
        files: g.files,
        symbols: g.symbols.iter().filter(|s| matches!(s.kind.as_str(), "function" | "method" | "handler")).count(),
        calls: g.calls.len(),
        routes: g.symbols.iter().filter(|s| s.kind == "route").count(),
        endpoints: g.symbols.iter().filter(|s| s.kind == "endpoint").count(),
        truncated: g.truncated,
        ms: g.ms,
        langs,
    };
    GRAPHS.lock().map_err(|e| e.to_string())?.insert(root, std::sync::Arc::new(Stored { g, out, inn }));
    Ok(sum)
}

/// Finds functions, methods, routes, endpoints and files by name, URL or path.
/// `Class::method` / `Class.method` narrows to a class or file.
#[tauri::command]
pub fn code_graph_search(root: String, query: String, limit: Option<usize>) -> Result<Vec<Hit>, String> {
    let st = stored(&root)?;
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let (owner, name_q) = match q.rsplit_once("::").or_else(|| q.rsplit_once("->")).or_else(|| {
        q.rsplit_once('.').filter(|(a, b)| !a.contains('/') && !b.contains('/') && !matches!(*b, "php" | "js" | "ts" | "vue" | "go" | "py" | "rs"))
    }) {
        Some((a, b)) if !a.is_empty() && !b.is_empty() && !q.contains(' ') => (Some(a.to_string()), b.to_string()),
        _ => (None, q.clone()),
    };
    let mut scored: Vec<(i64, u32)> = Vec::new();
    for (i, s) in st.g.symbols.iter().enumerate() {
        let name = s.name.to_lowercase();
        let file = s.file.to_lowercase();
        if let Some(o) = &owner {
            if !(s.parent.to_lowercase().contains(o.as_str()) || stem(&file).contains(o.as_str())) {
                continue;
            }
        }
        let mut sc: i64 = if name == name_q {
            100
        } else if name.starts_with(&name_q) {
            80
        } else if name.contains(&name_q) {
            60
        } else if owner.is_none() && file.contains(&name_q) {
            if s.kind == "file" { 40 } else { 0 }
        } else {
            0
        };
        if sc == 0 {
            continue;
        }
        sc += match s.kind.as_str() {
            "route" | "endpoint" => 8,
            "function" | "method" | "handler" => 5,
            "class" => 3,
            _ => 0,
        };
        let deg = st.inn[i].len() + st.out[i].len();
        sc += (deg as f64 + 1.0).log2().min(10.0) as i64;
        sc -= (s.file.matches('/').count() as i64).min(10) / 3;
        scored.push((-sc, i as u32));
    }
    scored.sort();
    Ok(scored.into_iter().take(limit.unwrap_or(60)).map(|(_, i)| hit(&st, i)).collect())
}

#[derive(Serialize)]
pub struct Link {
    pub call: u32,
    pub id: u32,
    pub line: u32,
    pub kind: &'static str,
    pub sure: bool,
    pub label: String,
}
#[derive(Serialize)]
pub struct Around {
    pub nodes: Vec<Hit>,
    pub edges: Vec<Link2>,
    pub callers: Vec<Link>,
    pub callees: Vec<Link>,
    pub cut: bool,
}
#[derive(Serialize)]
pub struct Link2 {
    pub from: u32,
    pub to: u32,
    pub kind: &'static str,
    pub sure: bool,
    pub label: String,
    pub line: u32,
    pub level: i32,
}

/// One symbol with who calls it (up to `depth_in` levels) and what it calls (`depth_out`).
#[tauri::command]
pub fn code_graph_around(root: String, id: u32, depth_in: u32, depth_out: u32, only_sure: Option<bool>, max_nodes: Option<usize>) -> Result<Around, String> {
    let st = stored(&root)?;
    if id as usize >= st.g.symbols.len() {
        return Err("símbolo inexistente".into());
    }
    let only_sure = only_sure.unwrap_or(false);
    let max_nodes = max_nodes.unwrap_or(160);
    let mut level: HashMap<u32, i32> = HashMap::from([(id, 0)]);
    let mut edges: Vec<Link2> = Vec::new();
    let mut cut = false;
    for (dir, depth) in [(1i32, depth_out), (-1i32, depth_in)] {
        let mut front = vec![id];
        for d in 1..=depth as i32 {
            let mut next = Vec::new();
            for n in &front {
                let list = if dir > 0 { &st.out[*n as usize] } else { &st.inn[*n as usize] };
                for ci in list {
                    let c = &st.g.calls[*ci as usize];
                    if only_sure && !c.sure {
                        continue;
                    }
                    let other = if dir > 0 { c.to } else { c.from };
                    if !level.contains_key(&other) {
                        if level.len() >= max_nodes {
                            cut = true;
                            continue;
                        }
                        level.insert(other, d * dir);
                        next.push(other);
                    }
                    edges.push(Link2 { from: c.from, to: c.to, kind: c.kind, sure: c.sure, label: c.label.clone(), line: c.line, level: d * dir });
                }
            }
            front = next;
        }
    }
    let mut seen = HashSet::new();
    edges.retain(|e| level.contains_key(&e.from) && level.contains_key(&e.to) && seen.insert((e.from, e.to)));
    let link = |ci: &u32, out: bool| {
        let c = &st.g.calls[*ci as usize];
        Link { call: *ci, id: if out { c.to } else { c.from }, line: c.line, kind: c.kind, sure: c.sure, label: c.label.clone() }
    };
    let mut nodes: Vec<Hit> = level.keys().map(|i| hit(&st, *i)).collect();
    nodes.sort_by_key(|h| (level[&h.id], h.file.clone(), h.line));
    Ok(Around {
        nodes,
        edges,
        callers: st.inn[id as usize].iter().map(|c| link(c, false)).collect(),
        callees: st.out[id as usize].iter().map(|c| link(c, true)).collect(),
        cut,
    })
}

#[derive(Serialize)]
pub struct Entry {
    pub routes: Vec<Hit>,
    pub endpoints: Vec<Hit>,
    pub hubs: Vec<Hit>,
}

/// Where to start in a project you do not know: its routes, the outside APIs it
/// calls and the functions most used by the rest of the code.
#[tauri::command]
pub fn code_graph_entry(root: String) -> Result<Entry, String> {
    let st = stored(&root)?;
    let by = |k: &str, n: usize| -> Vec<Hit> {
        let mut v: Vec<u32> = (0..st.g.symbols.len() as u32).filter(|i| st.g.symbols[*i as usize].kind == k).collect();
        v.sort_by_key(|i| (st.g.symbols[*i as usize].file.clone(), st.g.symbols[*i as usize].line));
        v.into_iter().take(n).map(|i| hit(&st, i)).collect()
    };
    let mut hubs: Vec<u32> = (0..st.g.symbols.len() as u32)
        .filter(|i| matches!(st.g.symbols[*i as usize].kind.as_str(), "function" | "method"))
        .collect();
    hubs.sort_by_key(|i| std::cmp::Reverse(st.inn[*i as usize].iter().filter(|c| st.g.calls[**c as usize].sure).count()));
    Ok(Entry { routes: by("route", 400), endpoints: by("endpoint", 100), hubs: hubs.into_iter().take(30).map(|i| hit(&st, i)).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(files: &[(&str, &str)]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("owee-cg-{}", uuid::Uuid::new_v4()));
        for (p, c) in files {
            let f = dir.join(p);
            std::fs::create_dir_all(f.parent().unwrap()).unwrap();
            std::fs::write(f, c).unwrap();
        }
        dir
    }
    fn find(g: &CodeGraph, name: &str, file_part: &str) -> u32 {
        g.symbols
            .iter()
            .position(|s| s.name == name && s.file.contains(file_part))
            .unwrap_or_else(|| panic!("no symbol {name} in {file_part}: {:?}", g.symbols.iter().map(|s| (&s.name, &s.file)).collect::<Vec<_>>())) as u32
    }
    fn linked(g: &CodeGraph, a: u32, b: u32) -> bool {
        g.calls.iter().any(|c| c.from == a && c.to == b)
    }
    /// a reaches b through at most `depth` edges
    fn reaches(g: &CodeGraph, a: u32, b: u32, depth: usize) -> bool {
        let mut front = vec![a];
        for _ in 0..depth {
            let next: Vec<u32> = g.calls.iter().filter(|c| front.contains(&c.from)).map(|c| c.to).collect();
            if next.contains(&b) {
                return true;
            }
            front = next;
        }
        false
    }

    #[test]
    fn php_router_and_vue_front() {
        let d = project(&[
            ("app/comunidad/api/routes.php", "<?php\nRouter::post('login', [AuthController::class, 'login'], 'publica');\nRouter::get('portal/pagos/{id}/recibo', [PortalController::class, 'recibo']);\n"),
            ("app/comunidad/api/controller/AuthController.php", "<?php\nclass AuthController {\n  public function login(): void {\n    $res = $this->llamarAuth('a', 'b');\n    Auth::emitir($res);\n  }\n  private function llamarAuth($u, $c) { return []; }\n}\n"),
            ("app/comunidad/api/controller/PortalController.php", "<?php\nclass PortalController { public function recibo() {} }\n"),
            ("app/comunidad/api/core/Auth.php", "<?php\nclass Auth { public static function emitir($x) { return 1; } }\n"),
            ("app/otro/api/routes.php", "<?php\nRouter::post('login', [AuthController::class, 'login']);\n"),
            ("app/otro/api/controller/AuthController.php", "<?php\nclass AuthController { public function login() {} }\n"),
            ("app/comunidad/frontend/src/pages/LoginPage.vue", "<template><q-form @submit=\"entrar\"></q-form></template>\n<script setup>\nimport { http } from 'boot/axios'\nasync function entrar() {\n  const r = await http.post('login', { usuario: 1 })\n}\nfunction recibo(id) { return api.get(`portal/pagos/${id}/recibo`) }\n</script>\n"),
        ]);
        let g = build(d.to_str().unwrap()).unwrap();
        let entrar = find(&g, "entrar", "LoginPage.vue");
        let page = find(&g, "LoginPage.vue", "LoginPage.vue");
        assert!(linked(&g, page, entrar), "template @submit -> entrar");
        let route = find(&g, "POST login", "comunidad/api/routes.php");
        assert!(linked(&g, entrar, route), "http.post('login') -> route of the same module");
        let other = find(&g, "POST login", "otro/api/routes.php");
        assert!(!linked(&g, entrar, other), "not the other module's route");
        let login = find(&g, "login", "comunidad/api/controller/AuthController.php");
        assert!(linked(&g, route, login), "route -> AuthController::login");
        let llamar = find(&g, "llamarAuth", "AuthController.php");
        assert!(linked(&g, login, llamar), "$this->llamarAuth");
        let emitir = find(&g, "emitir", "Auth.php");
        assert!(linked(&g, login, emitir), "Auth::emitir");
        let recibo_fn = find(&g, "recibo", "LoginPage.vue");
        let recibo_route = find(&g, "GET portal/pagos/{id}/recibo", "comunidad/api/routes.php");
        assert!(linked(&g, recibo_fn, recibo_route), "template URL with ${{id}} -> {{id}} route");
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn go_server_and_react_front() {
        let d = project(&[
            ("api/main.go", "package main\n\nfunc main() {\n\tr := gin.Default()\n\tapi := r.Group(\"/api\")\n\tapi.POST(\"/login\", handlers.Login)\n\thttp.HandleFunc(\"GET /health\", func(w http.ResponseWriter, r *http.Request) { ping() })\n}\n\nfunc ping() {}\n"),
            ("api/handlers/auth.go", "package handlers\n\ntype Server struct{}\n\nfunc Login(c *gin.Context) {\n\tcheckPassword(\"x\")\n\treq, _ := http.NewRequest(http.MethodPost, \"https://pay.example.com/v1/charges\", nil)\n\t_ = req\n}\n\nfunc checkPassword(p string) bool { return true }\n\nfunc (s *Server) Logout() {}\n"),
            ("web/src/Login.tsx", "export function Login() {\n  const submit = async () => { await fetch('/api/login', { method: 'POST' }) }\n  return <button onClick={submit}>x</button>\n}\n"),
        ]);
        let g = build(d.to_str().unwrap()).unwrap();
        let submit = find(&g, "submit", "Login.tsx");
        let comp = find(&g, "Login", "Login.tsx");
        assert!(linked(&g, comp, submit), "onClick={submit}");
        let route = find(&g, "POST /login", "main.go");
        assert!(linked(&g, submit, route), "fetch POST /api/login -> group route /login");
        let login = find(&g, "Login", "handlers/auth.go");
        assert!(linked(&g, route, login), "route -> handlers.Login");
        assert!(linked(&g, login, find(&g, "checkPassword", "auth.go")));
        assert!(g.symbols.iter().any(|s| s.kind == "endpoint" && s.name == "POST https://pay.example.com/v1/charges"), "http.NewRequest(http.MethodPost, …)");
        let health = find(&g, "GET /health", "main.go");
        assert!(reaches(&g, health, find(&g, "ping", "main.go"), 2), "inline handler calls ping");
        let logout = find(&g, "Logout", "auth.go");
        assert_eq!(g.symbols[logout as usize].parent, "Server");
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn python_and_tauri() {
        let d = project(&[
            ("backend/app.py", "from flask import Flask\napp = Flask(__name__)\n\n@app.route('/login', methods=['POST'])\ndef login():\n    return check_user()\n\ndef check_user():\n    return True\n"),
            ("backend/urls.py", "urlpatterns = [path('perfil/', views.perfil)]\n"),
            ("backend/views.py", "def perfil(request):\n    pass\n"),
            ("src/main.js", "import { invoke } from '@tauri-apps/api/core'\nexport async function guardar() { await invoke('save_file', { path: 'x' }) }\nexport async function entrar() { await axios.post('/login', {}) }\nfunction perfil() { return fetch(`${BASE}/perfil/`) }\n"),
            ("src-tauri/src/lib.rs", "#[tauri::command]\npub fn save_file(path: String) -> Result<(), String> {\n    write_it(&path)\n}\n\nfn write_it(p: &str) -> Result<(), String> { Ok(()) }\n\nstruct Store;\nimpl Store {\n    fn open() -> Self { Store::helper(); Store }\n    fn helper() {}\n}\n"),
        ]);
        let g = build(d.to_str().unwrap()).unwrap();
        let guardar = find(&g, "guardar", "main.js");
        let cmd = find(&g, "invoke save_file", "lib.rs");
        assert!(linked(&g, guardar, cmd), "invoke('save_file') -> #[tauri::command]");
        let save = find(&g, "save_file", "lib.rs");
        assert!(linked(&g, cmd, save));
        assert!(linked(&g, save, find(&g, "write_it", "lib.rs")));
        assert!(linked(&g, find(&g, "open", "lib.rs"), find(&g, "helper", "lib.rs")), "Store::helper");
        let entrar = find(&g, "entrar", "main.js");
        let flask = find(&g, "POST /login", "app.py");
        assert!(linked(&g, entrar, flask), "axios.post -> flask route");
        assert!(linked(&g, flask, find(&g, "login", "app.py")));
        assert!(linked(&g, find(&g, "login", "app.py"), find(&g, "check_user", "app.py")));
        let django = find(&g, "ANY perfil/", "urls.py");
        assert!(linked(&g, find(&g, "perfil", "main.js"), django), "fetch(`${{BASE}}/perfil/`) -> django path");
        assert!(linked(&g, django, find(&g, "perfil", "views.py")), "views.perfil");
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn plain_php_forms_and_includes() {
        let d = project(&[
            ("index.php", "<?php include 'inc/db.php'; ?>\n<form method=\"post\" action=\"login.php\"><input></form>\n<button onclick=\"validar()\">x</button>\n<script>function validar(){ $.ajax({ url: 'ajax/check.php', type: 'POST' }) }</script>\n"),
            ("login.php", "<?php\nrequire_once __DIR__ . '/inc/db.php';\nfunction autenticar($u) { return conectar(); }\nautenticar($_POST['u']);\n"),
            ("inc/db.php", "<?php\nfunction conectar() { return new PDO('x'); }\n"),
            ("ajax/check.php", "<?php echo 1;\n"),
        ]);
        let g = build(d.to_str().unwrap()).unwrap();
        let index = find(&g, "index.php", "index.php");
        let login = find(&g, "login.php", "login.php");
        assert!(linked(&g, index, login), "<form action=login.php>");
        assert!(linked(&g, index, find(&g, "db.php", "inc/db.php")), "include");
        let validar = find(&g, "validar", "index.php");
        assert!(linked(&g, index, validar), "onclick=validar()");
        assert!(linked(&g, validar, find(&g, "check.php", "ajax/check.php")), "$.ajax url");
        assert!(linked(&g, login, find(&g, "autenticar", "login.php")));
        assert!(linked(&g, find(&g, "autenticar", "login.php"), find(&g, "conectar", "db.php")), "function from included file");
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn wrappers_and_groups() {
        let d = project(&[
            ("services/api/routes.go", "package api\n\nfunc routes(r chi.Router, d *Deps) {\n\tr.Route(\"/me/articles\", func(r chi.Router) {\n\t\tr.Get(\"/\", d.handleMyIndex)\n\t\tr.Post(\"/{uuid}/publish\", d.handlePublish)\n\t})\n}\n\nfunc (d *Deps) handleMyIndex() {}\nfunc (d *Deps) handlePublish() {}\n"),
            ("web/app/lib/http.ts", "export async function api(method: string, path: string) { return fetch(API_URL + path, { method }) }\n"),
            ("web/app/api/articles.ts", "import { api } from '../lib/http'\nexport const articlesApi = {\n  mine: () => api('GET', '/me/articles'),\n  publish: (id: string) => api('POST', `/me/articles/${id}/publish`),\n}\n"),
            ("web/app/routes/Mine.tsx", "import { articlesApi } from '../api/articles'\nexport function Mine() { const q = useQuery({ queryFn: articlesApi.mine }); return null }\n"),
            ("routes/api.php", "<?php\nRoute::prefix('admin')->group(function () {\n  Route::post('/users', 'UserController@store');\n});\n"),
            ("app/Http/Controllers/UserController.php", "<?php\nclass UserController { public function store() {} }\n"),
            ("resources/js/users.js", "export function crear() { return apiPost('/admin/users', {}) }\n"),
        ]);
        let g = build(d.to_str().unwrap()).unwrap();
        let mine = find(&g, "mine", "articles.ts");
        let idx = find(&g, "GET /me/articles", "routes.go");
        assert!(linked(&g, mine, idx), "api('GET', '/me/articles') -> chi group route");
        assert!(linked(&g, find(&g, "publish", "articles.ts"), find(&g, "POST /me/articles/{uuid}/publish", "routes.go")));
        assert!(linked(&g, idx, find(&g, "handleMyIndex", "routes.go")));
        assert!(linked(&g, find(&g, "Mine", "Mine.tsx"), mine), "queryFn: articlesApi.mine");
        let lr = find(&g, "POST /admin/users", "api.php");
        assert!(linked(&g, find(&g, "crear", "users.js"), lr), "apiPost + Route::prefix group");
        assert!(linked(&g, lr, find(&g, "store", "UserController.php")), "'UserController@store'");
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn bundles() {
        assert!(is_bundle("LoginPage-BZeACAhf.js"));
        assert!(is_bundle("index.3f2a9c1b.js"));
        assert!(is_bundle("PortalLoginPage-aQCns-bQ.js"));
        assert!(!is_bundle("auth-controller.js"));
        assert!(!is_bundle("mi-componente.vue.js"));
        assert!(is_bundle("app.bundle.js"));
        assert!(!is_bundle("LoginPage.js"));
        assert!(!is_bundle("use-sesion.js"));
        assert!(!is_bundle("auth-controller.js"));
        assert!(!is_bundle("respaldoSesion.js"));
    }

    /// OWEE_CODE=<root> OWEE_AROUND=<symbol name> OWEE_OUT=<file>: dumps the view data of one symbol
    #[test]
    fn adhoc_around() {
        let (Ok(p), Ok(name), Ok(out)) = (std::env::var("OWEE_CODE"), std::env::var("OWEE_AROUND"), std::env::var("OWEE_OUT")) else { return };
        tokio::runtime::Runtime::new().unwrap().block_on(scan_code_graph(p.clone())).unwrap();
        let hits = code_graph_search(p.clone(), name.clone(), Some(5)).unwrap();
        let h = hits.iter().find(|h| h.name == name).or(hits.first()).expect("found");
        let a = code_graph_around(p.clone(), h.id, 1, 2, None, None).unwrap();
        let mut all = serde_json::Map::new();
        for n in &a.nodes {
            for (i, o, m) in [(1, 2, 160), (1, 1, 600), (2, 2, 160), (1, 3, 160)] {
                let x = code_graph_around(p.clone(), n.id, i, o, None, Some(m)).unwrap();
                all.insert(format!("{}:{}:{}:{}", n.id, i, o, m), serde_json::to_value(&x).unwrap());
            }
        }
        let entry = code_graph_entry(p).unwrap();
        std::fs::write(out, serde_json::to_string(&serde_json::json!({ "center": h.id, "around": a, "all": all, "entry": entry })).unwrap()).unwrap();
    }

    #[test]
    fn adhoc_scan() {
        let Ok(p) = std::env::var("OWEE_CODE") else { return };
        let g = build(&p).unwrap();
        let mut kinds: HashMap<&str, usize> = HashMap::new();
        for s in &g.symbols {
            *kinds.entry(s.kind.as_str()).or_default() += 1;
        }
        let mut ck: HashMap<&str, usize> = HashMap::new();
        for c in &g.calls {
            *ck.entry(c.kind).or_default() += 1;
        }
        let json = serde_json::to_string(&g).unwrap();
        println!("RESULT files={} symbols={} calls={} ms={} json={}KB kinds={kinds:?} calls={ck:?}", g.files, g.symbols.len(), g.calls.len(), g.ms, json.len() / 1024);
        if let Ok(q) = std::env::var("OWEE_Q") {
            for (i, s) in g.symbols.iter().enumerate().filter(|(_, s)| s.name.to_lowercase().contains(&q.to_lowercase()) || s.file.contains(&q)).take(40) {
                let outs: Vec<String> = g.calls.iter().filter(|c| c.from == i as u32).map(|c| format!("{}{}:{}", if c.sure { "" } else { "?" }, g.symbols[c.to as usize].name, g.symbols[c.to as usize].file)).take(8).collect();
                let ins = g.calls.iter().filter(|c| c.to == i as u32).count();
                println!("  [{}] {} @ {}:{}  <-{} -> {:?}", s.kind, s.name, s.file, s.line, ins, outs);
            }
        }
    }
}
