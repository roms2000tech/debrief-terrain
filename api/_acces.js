// Code d'accès de l'appli. Modifiable dans Vercel avec la variable CODE_ACCES.
// Les fichiers qui commencent par _ ne deviennent pas des adresses /api/ sur Vercel.
export const codeAttendu = () => process.env.CODE_ACCES || "1893";
export const codeOk = (req) => (req.headers["x-code"] || "") === codeAttendu();
