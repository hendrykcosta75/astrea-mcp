/**
 * Testa o login com as credenciais do ambiente e mostra o usuário (sem token).
 * Uso: node --env-file=.env dist/check-login.js
 */
import { AstreaClient, redact } from "./client.js";

const client = AstreaClient.fromEnv();
try {
  const s = await client.getSession();
  console.log("Login OK. userId:", s.userId ?? "(não identificado)");
  console.log(JSON.stringify(redact(s.user), null, 2).slice(0, 3000));
  await client.logout();
} catch (e) {
  console.error("Falha:", e instanceof Error ? e.message : e);
  process.exit(1);
}
