// CodeMirror language support per OweeCode language id (see detectLanguage in useEditorStore).
// Shared by the editor and the read-only code views (Flows, Design).
import { StreamLanguage } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { php } from '@codemirror/lang-php'
import { cpp } from '@codemirror/lang-cpp'
import { go } from '@codemirror/lang-go'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { vue } from '@codemirror/lang-vue'
import { sql } from '@codemirror/lang-sql'
import { markdown } from '@codemirror/lang-markdown'
import { css } from '@codemirror/lang-css'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { json as jsonMode } from '@codemirror/legacy-modes/mode/javascript'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { xml } from '@codemirror/legacy-modes/mode/xml'
import { dart, kotlin, java, csharp } from '@codemirror/legacy-modes/mode/clike'
import { groovy } from '@codemirror/legacy-modes/mode/groovy'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { jinja2 } from '@codemirror/legacy-modes/mode/jinja2'
import { svelte } from '@replit/codemirror-lang-svelte'
import { qmlLanguage } from './qmlLanguage'
import { adaLanguage } from './adaLanguage'
import { astroLanguage } from './astroLanguage'

export function getLangExtension(lang: string) {
  switch (lang) {
    case 'javascript': return javascript()
    case 'typescript': return javascript({ typescript: true })
    // Split from plain js/ts: without jsx:true the JS/TS grammar doesn't
    // understand JSX tags at all, which is what React/Next.js/Qwik/Solid
    // .jsx/.tsx files actually are — this was silently mis-highlighting them.
    case 'jsx':        return javascript({ jsx: true })
    case 'tsx':        return javascript({ jsx: true, typescript: true })
    case 'html':       return html()
    case 'vue':        return vue()
    case 'svelte':     return svelte()
    case 'php':        return php()
    case 'cpp':        return cpp()
    case 'go':         return go()
    case 'python':     return python()
    case 'rust':       return rust()
    case 'sql':        return sql()
    case 'markdown':   return markdown()
    case 'css':        return css()
    case 'shell':      return StreamLanguage.define(shell)
    case 'json':       return StreamLanguage.define(jsonMode)
    case 'yaml':       return StreamLanguage.define(yaml)
    case 'toml':       return StreamLanguage.define(toml)
    case 'xml':        return StreamLanguage.define(xml)
    case 'dart':       return StreamLanguage.define(dart)
    case 'kotlin':     return StreamLanguage.define(kotlin)
    case 'java':       return StreamLanguage.define(java)
    case 'csharp':     return StreamLanguage.define(csharp)
    case 'groovy':     return StreamLanguage.define(groovy)
    case 'swift':      return StreamLanguage.define(swift)
    case 'properties': return StreamLanguage.define(properties)
    case 'qml':        return StreamLanguage.define(qmlLanguage)
    case 'gdscript':   return python()   // GDScript is Python-like: func/var/extends/signal highlight well enough
    case 'godotscene': return StreamLanguage.define(toml)
    case 'vala':       return StreamLanguage.define(csharp)
    case 'blueprint':  return StreamLanguage.define(csharp)
    case 'ada':        return StreamLanguage.define(adaLanguage)
    case 'handlebars': return StreamLanguage.define(jinja2)
    case 'astro':      return StreamLanguage.define(astroLanguage)
    default:           return []
  }
}
