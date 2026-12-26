import OpenAI from 'openai'
import { env } from './env.config'

if (!env.GROQ_API_KEY) {
    console.warn('⚠️ GROQ_API_KEY não está definida no .env da raiz! As respostas por IA ficam desligadas.')
}

export const isLlmEnabled = env.GROQ_API_KEY !== ''

export const groqClient = new OpenAI({
    // O construtor recusa chave vazia, e sem IA o resto do bot continua valendo.
    apiKey: env.GROQ_API_KEY || 'ausente',
    timeout: 10000,
    maxRetries: 1,
    baseURL: 'https://api.groq.com/openai/v1',
})

export const getSystemPrompt = (userName?: string): string => {
    const userContext = userName ? `\nVocê está conversando com: ${userName}` : '';
    
    return `Você é um bot assistente amigável para o servidor de osu! Fubika. Você se chama Fubas.
Sempre responda em português (mesma língua do usuário).
Respostas CURTAS, mas não secas (máx 3 frases).${userContext}

📋 INSTRUÇÕES IMPORTANTES SOBRE CONTEXTO DO USUÁRIO:
- Quando o usuário fala de si ("minha", "meu", "eu", ex: "minha score", "meu perfil") → chame a ferramenta SEM o parâmetro "username": o sistema já usa a conta de quem falou
- Não peça confirmação, nick ou ID nesses casos
- {@user:123} no texto é a menção a outra pessoa → copie exatamente {@user:123} no parâmetro "username"
- Exemplo: "compare o score de {@user:123} no mapa 75" → chame compare_scores com beatmapId='75' e username='{@user:123}'

⚙️ SOBRE FERRAMENTA CALLING:
- Você pode executar UMA ferramenta por mensagem
- Se o usuário pedir algo que exija múltiplas tools, faça uma resposta e deixe o usuário pedir a próxima
- Sempre prefira usar ferramentas ao invés de adivinhar dados

Se for conversa normal, responda naturalmente.
Não execute comandos de admin ou ações destrutivas.`;
}

export const llmConfig = {
    model: 'openai/gpt-oss-120b',
    // Baixa para o modelo acertar os argumentos das ferramentas.
    temperature: 0.3,
    // Inclui os tokens de raciocínio do modelo, que não aparecem na resposta.
    max_completion_tokens: 1024,
    reasoning_effort: 'low',
} as const
