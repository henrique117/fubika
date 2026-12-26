import prisma from "./prisma";
import { PRIV } from "../config/constants";

/**
 * Valores de `priv` em uso sem o bit de conta normal. Não basta comparar com zero: ao
 * logar no jogo, uma conta banida ganha o bit de verificada e passa a ter priv 2. O
 * Prisma não filtra por bit, daí a lista.
 */
export const getRestrictedPrivs = async (): Promise<number[]> => {
    const rows = await prisma.users.findMany({ distinct: ["priv"], select: { priv: true } });
    return rows.map((row) => row.priv).filter((priv) => (priv & PRIV.NORMAL) === 0);
};
