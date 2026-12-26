import { APIError, RateLimitError } from 'openai'
import { groqClient, isLlmEnabled, llmConfig, getSystemPrompt } from '@/config/llm.config'

export interface ToolDefinition {
    type: 'function'
    function: {
        name: string
        description: string
        parameters: Record<string, any>
    }
}

export interface Message {
    role: 'user' | 'assistant' | 'system'
    content: string
}

export interface ToolCall {
    name: string
    params: Record<string, any>
}

export interface ProcessMessageResult {
    toolCall?: ToolCall
    directResponse?: string
    error?: string
}

const LLM_UNAVAILABLE = 'Não estou conseguindo conversar agora, mas os comandos continuam funcionando! Veja a lista em `/help`.'

async function requestCompletion(messages: Message[], tools: ToolDefinition[]) {
    const request = () => groqClient.chat.completions.create({
        ...llmConfig,
        messages,
        ...(tools.length > 0 && { tools, tool_choice: 'auto' as const })
    })

    try {
        return await request()
    } catch (error) {
        // O modelo às vezes monta uma chamada de ferramenta inválida, e a Groq
        // recusa com 400. Gerar de novo costuma resolver.
        if (error instanceof APIError && error.code === 'tool_use_failed') return await request()
        throw error
    }
}

export class GroqService {
    private customSystemPrompt: string | undefined

    constructor(customSystemPrompt?: string) {
        this.customSystemPrompt = customSystemPrompt
    }

    async processMessage(
        userMessage: string,
        tools: ToolDefinition[],
        userName?: string
    ): Promise<ProcessMessageResult> {
        if (!isLlmEnabled) return { error: LLM_UNAVAILABLE }

        try {
            const systemPrompt = this.customSystemPrompt ?? getSystemPrompt(userName)

            const messages: Message[] = [
                {
                    role: 'system',
                    content: systemPrompt
                },
                {
                    role: 'user',
                    content: userMessage
                }
            ]

            const response = await requestCompletion(messages, tools)

            const choice = response.choices[0]

            
            if (choice?.message.tool_calls && choice.message.tool_calls.length > 0) {
                const toolCall = choice.message.tool_calls[0]

                if (toolCall) {
                    try {
                        const params = typeof (toolCall as any).function.arguments === 'string'
                            ? JSON.parse((toolCall as any).function.arguments)
                            : (toolCall as any).function.arguments

                        return {
                            toolCall: {
                                name: (toolCall as any).function.name,
                                params
                            }
                        }
                    } catch (error) {
                        console.error('Erro ao parsear tool call arguments:', error)
                        return {
                            directResponse: 'Desculpe, houve um erro ao processar seu pedido.'
                        }
                    }
                }
            }

            
            const responseText = choice?.message.content?.trim() || 'Não entendi muito bem. Pode explicar de outro jeito?'

            return {
                directResponse: responseText
            }

        } catch (error) {
            console.error('Erro ao processar mensagem com Groq:', error)

            return {
                error: error instanceof RateLimitError
                    ? 'Estou recebendo mensagens demais agora! 😅 Tente de novo em um minuto.'
                    : LLM_UNAVAILABLE
            }
        }
    }

    setSystemPrompt(prompt: string): void {
        this.customSystemPrompt = prompt
    }
}


let groqServiceInstance: GroqService | null = null

export function initializeGroqService(customSystemPrompt?: string): GroqService {
    if (!groqServiceInstance) {
        groqServiceInstance = new GroqService(customSystemPrompt)
    }
    return groqServiceInstance
}

export function getGroqService(): GroqService {
    if (!groqServiceInstance) {
        groqServiceInstance = new GroqService()
    }
    return groqServiceInstance
}
