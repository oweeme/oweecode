// Hand-off from other views to Flows > "Funciones y llamadas": show the call chain of this function.
import { reactive } from 'vue'
export const flowRequest = reactive({ symbol: null as { name: string; file: string } | null })
