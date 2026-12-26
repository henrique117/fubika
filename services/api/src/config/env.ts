const toNumber = (value: string | undefined, fallback: number): number => {
    if (value === undefined || value === "") return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const DEFAULT_JWT_SECRET = "fubika_secret_2026";

// Valores que estão no repositório público: qualquer pessoa assinaria um token com eles.
const PUBLIC_JWT_SECRETS = [DEFAULT_JWT_SECRET, "troque_este_segredo"];

const MIN_JWT_SECRET_LENGTH = 32;

/** Impede a API de subir em produção com um segredo de JWT conhecido. */
export const checkJwtSecret = (secret: string, isProduction: boolean): string | null => {
    if (!isProduction) return null;

    if (!secret || PUBLIC_JWT_SECRETS.includes(secret)) {
        throw new Error(
            "JWT_SECRET ausente ou com o valor de exemplo. Gere um com `openssl rand -hex 32` e defina no .env."
        );
    }

    if (secret.length < MIN_JWT_SECRET_LENGTH) {
        return `JWT_SECRET tem menos de ${MIN_JWT_SECRET_LENGTH} caracteres. Gere um mais forte com \`openssl rand -hex 32\`.`;
    }

    return null;
};

export const env = {
    nodeEnv: process.env.NODE_ENV ?? "development",
    isProduction: process.env.NODE_ENV === "production",
    isTest: process.env.NODE_ENV === "test",

    port: toNumber(process.env.API_PORT, 3000),
    host: process.env.API_HOST ?? "0.0.0.0",

    jwtSecret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",

    // Mesma API_KEY que o bot envia em x-api-key. Vazia = nenhum pedido é aceito como bot.
    botApiKey: process.env.API_KEY?.trim() ?? "",

    domain: process.env.DOMAIN ?? "bpy.local",
    ownerDiscordId: process.env.OWNER_DISCORD_ID ?? "520994132458471438",

    osu: {
        clientId: toNumber(process.env.OSU_CLIENT_ID, 0),
        clientSecret: process.env.OSU_CLIENT_SECRET ?? "",
    },

    redis: {
        url:
            process.env.REDIS_URL ??
            `redis://${process.env.REDIS_HOST ?? "redis"}:${process.env.REDIS_PORT ?? 6379}`,
    },

    upload: {
        maxFileSizeBytes: toNumber(process.env.UPLOAD_MAX_SIZE, 2_000_000),
    },

    server: {
        connectionTimeoutMs: toNumber(process.env.CONNECTION_TIMEOUT_MS, 0),
        keepAliveTimeoutMs: toNumber(process.env.KEEP_ALIVE_TIMEOUT_MS, 72_000),
        requestTimeoutMs: toNumber(process.env.REQUEST_TIMEOUT_MS, 30_000),
    },

    rateLimit: {
        max: toNumber(process.env.RATE_LIMIT_MAX, 100),
        // O bot atende o Discord inteiro a partir de um IP só.
        botMax: toNumber(process.env.RATE_LIMIT_BOT_MAX, 1_000),
        windowMs: toNumber(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    },
} as const;

export type Env = typeof env;
