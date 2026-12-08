import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // O app é inteiro por usuário (sessão em cookie), então as telas são renderizadas por requisição.
  // O modo "Cache Components" que o gerador do projeto liga por padrão exige Suspense em cada leitura
  // de cookie ou parâmetro; ele só traz ganho para páginas públicas e estáticas.
  cacheComponents: false,
  partialPrefetching: false,
};

export default nextConfig;
