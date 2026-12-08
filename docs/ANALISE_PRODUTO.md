# Escalvy — Análise completa do produto

> Versão 1 · 08/12/2026 · base para construir e vender o sistema (Vercel + Supabase, multiempresa e multilogin).
> Este documento **não é parecer jurídico**. Toda regra tem uma coluna de **status**; o produto só afirma o que está confirmado e sinaliza o resto como pendente.

---

## Estado da construção (08/12/2026)

| Item | Estado |
|---|---|
| Motor de regras (JavaScript) com testes automáticos (`npm run test:engine`) | ✅ pronto, dentro do app (`web/src/engine`) |
| Regras novas desta análise: 8h24 da liminar, art. 386 por sexo, feriado no comércio, menor e aprendiz, horas noturnas | ✅ no motor, com teste |
| Projeto Supabase `escala-inteligente` (São Paulo, plano gratuito) | ✅ criado |
| Esquema multiempresa com RLS (`supabase/migrations/0001` e `0002`) | ✅ aplicado |
| Teste de isolamento entre empresas e papéis (`supabase/tests/rls_isolamento.sql`) | ✅ 29 verificações, todas como esperado |
| Verificadores de segurança e desempenho do Supabase | ✅ sem pendência; resta só o aviso intencional das duas RPCs públicas |
| Aplicação Next.js: login, empresa, convites, usuários, equipe, regras, quadro de escala com IA, publicar e portal do funcionário | ✅ pronta e testada no navegador (`web/`) |
| Migrações 0003 a 0006 (e-mail no perfil, gravação atômica, travas de publicação, exclusão de empresa) e testes SQL | ✅ aplicadas e testadas |
| Publicação na Vercel via GitHub | ⬜ depende do repositório e da conexão feita por você (passo a passo no README) |
| Redesign estilo Apple (vidro, abas no celular, folhas, interruptores, modo escuro) | ✅ feito e conferido no celular e no computador |
| Tela de horas e custo | ✅ no app (`/app/horas`) |
| Pedidos em texto: leitor local testado; Claude no servidor com chave opcional | 🟡 leitor local ✅; **Claude ainda não testado com chave real** |
| Convite por e-mail (Resend, opcional) | 🟡 implementado; **envio real não testado** (precisa de chave e domínio) |
| Cobrança (Asaas) | ⬜ fase comercial |

---

## 0. Resumo executivo

**O que é:** um sistema web em que o empresário monta a escala de trabalho com ajuda de IA. O motor de regras valida cada alteração na hora e mostra o que está fora da regra, com a base legal ao lado.

**Por que agora:** a **EC 141/2026** (promulgada em 16/10/2026) muda o art. 7º da Constituição. A partir de **16/12/2026** o teto cai para 42h e passam a ser 2 dias de repouso semanal. A partir de **16/12/2027** o teto é 40h. Toda empresa com empregados CLT precisa refazer escalas, e as regras ainda estão sendo regulamentadas. Esse é o momento de venda.

**Diferencial:** o empresário não precisa entender a regra. O sistema monta, valida, explica e corrige. Quando a regra mudar (e vai mudar), o motor é atualizado para todos os clientes de uma vez.

**O que já existe (protótipo local):** gerador de escala por busca otimizada, validação ao vivo, alertas com base legal, regime por data, intervalo, feriados, banco de horas, horas extras e resumo de custo. Tudo em JavaScript puro, com 14 testes passando.

**O que falta para vender:** conta de usuário e multiempresa, banco de dados, publicação e aprovação da escala, portal do funcionário, notificações, cobrança, auditoria, LGPD, regras de proteção (sexo, menores, aprendiz, noturno) e infraestrutura de produção.

---

## 1. Base legal verificada em 08/12/2026

Fontes lidas nesta análise: texto da EC 141/2026 no Planalto, notícias do Senado e do Planalto, IOB, Senior, Barbieri Advogados, Migalhas, TRT-3, Portal da Indústria. As fontes secundárias divergem em detalhes, e isso está marcado.

| # | Regra | Fonte | Status |
|---|---|---|---|
| L1 | Jornada normal de até **8h por dia e 40h por semana**; compensação e redução por acordo ou convenção coletiva | EC 141/2026 (nova redação do art. 7º, XIII, CF) | **Confirmado** (texto oficial) |
| L2 | **2 dias de repouso semanal remunerado**, um deles preferencialmente aos domingos | EC 141/2026 (art. 7º, XV) | **Confirmado**; vale a partir de 16/12/2026 |
| L3 | Transição: teto de **42h** a partir de 16/12/2026; teto de **40h** a partir de 16/12/2027 | EC 141/2026, art. 6º, I e II | **Confirmado**; as datas são cálculo a partir da publicação de 16/10/2026 |
| L4 | Sem redução de salário (inclui pisos); vale para contratos em vigor | EC 141/2026, art. 2º | **Confirmado** |
| L5 | Quem já tem jornada de 40h ou menos não tem a jornada reduzida proporcionalmente, mas ganha o 2º repouso | EC 141/2026, art. 4º | **Confirmado** |
| L6 | Cláusulas de convenção ou acordo coletivo incompatíveis perdem efeito após 2 meses da publicação | EC 141/2026, art. 3º | **Confirmado** |
| L7 | **Regime compensatório (exceção):** convenção ou acordo coletivo podem fixar, em média, 2 dias de repouso por **mês-calendário**, garantido ao menos 1 dia em cada semana | EC 141/2026, art. 7º, § 2º | **Confirmado**; exige instrumento coletivo |
| L8 | Até 15/12/2027 convenção ou acordo podem ampliar a jornada diária para distribuir as 42h em 5 dias | EC 141/2026, art. 7º (das disposições transitórias) | **Confirmado** |
| L9 | **Liminar do STF (Min. Flávio Dino, 12/11/2026, ADIs 8.041 e 8.042):** sem acordo ou convenção até 15/12/2026, as 42h podem ser distribuídas em 5 dias de **8h24**; os 24 minutos acima de 8h **não** pagam adicional de hora extra. Vale na transição | Barbieri Advogados (secundária) | **Liminar sujeita a referendo do Plenário.** Conferir o andamento antes de usar |
| L10 | **Decreto 13.173/2026** (19/11/2026): divisores **220 / 210 / 200** para 44h / 42h / 40h; prevalece o divisor mais favorável. Turnos ininterruptos de revezamento: 6h por dia, salvo convenção. 12x36: compensação ou pagamento de extras quando a média mensal passar do limite | IOB e Barbieri (secundárias) | Existe e foi publicado; **ler o texto oficial** antes de fixar cálculos |
| L11 | A distribuição das folgas, o repouso semanal (Lei 605/1949) e os regimes especiais foram **delegados ao MTE**. A "garantia de 8 folgas em 30 dias", dita pelo ministro em entrevista, **não consta** do decreto | Barbieri (secundária) | **Pendente de ato do MTE**; acompanhar |
| L12 | **Diplomado de nível superior** com remuneração mensal ≥ 2,5× o teto do RGPS fica fora das regras de duração e do controle de jornada, salvo liberalidade ou norma coletiva | EC 141/2026, art. 8º | **Confirmado** |
| L13 | **MEI, ME e EPP:** lei complementar poderá criar medidas transitórias, condicionadas à manutenção do emprego | EC 141/2026, art. 5º | **Sem prazo**; acompanhar |
| L14 | Mulher que trabalha aos domingos: **escala de revezamento quinzenal** que favoreça o repouso dominical; descumprir pode gerar pagamento em dobro | CLT art. 386 (mantido pela Reforma de 2017); TRT-3, IRDR tema 42 | **Vigente.** Alcance da negociação coletiva ainda é discutido |
| L15 | Art. 384 da CLT (15 min antes de hora extra da mulher) | Fontes divergem; uma afirma revogação pela Lei 13.467/2017 | **Não implementar.** Conferir texto atual |
| L16 | **Comércio, domingos:** repouso coincidente com domingo ao menos 1 vez em 3 semanas | Lei 10.101/2000, art. 6º | Vigente |
| L17 | **Comércio, feriados:** exige **convenção coletiva** (e a lei municipal), salvo atividades com autorização permanente (Anexo IV da Portaria 671/2021) | Portaria MTE 1.316/2026 (21/07/2026), que revogou a Portaria 3.665/2023 | Vigente; datas de vigência variam nas fontes |
| L18 | **Menor de 18 anos:** proibido trabalho noturno (22h às 5h), proibida a prorrogação da jornada, 8h por dia, intervalo entre jornadas de 11h, soma das horas se tiver mais de um empregador | CLT arts. 404, 411 a 414; CF art. 7º, XXXIII | Fonte secundária; **conferir no Planalto** |
| L19 | **Aprendiz:** até 6h por dia (8h se concluiu o fundamental, contando as horas teóricas); proibidas prorrogação e compensação | CLT art. 432 | Fonte secundária; conferir |
| L20 | **Intervalo no turno:** até 4h nenhum; mais de 4h até 6h = 15 min; mais de 6h = 1h (30 min com convenção) | CLT art. 71 | Vigente |
| L21 | **Intervalo entre jornadas:** 11h; **repouso semanal:** 24h consecutivas; máximo de 6 dias seguidos | CLT arts. 66 e 67; Lei 605/1949 | Vigente |
| L22 | **Trabalho noturno (urbano):** 22h às 5h, hora reduzida de 52min30s, adicional mínimo de 20% | CLT art. 73 | Conhecimento geral; **conferir texto** (rural e outras categorias têm regras próprias) |
| L23 | **Banco de horas:** mesmo mês (acordo individual), até 6 meses (individual escrito), até 1 ano (coletivo) | CLT art. 59, §§ 2º, 5º e 6º | Vigente |
| L24 | **Hora extra:** adicional mínimo de 50%; até 2h por dia; valor-hora = salário ÷ divisor | CLT art. 59 e Decreto 13.173 | Vigente |

### O que mudou em relação ao documento `regras_escala_5x2.md`
1. Os atos citados lá como "não verificados" **existem**: EC 141/2026 e Decreto 13.173/2026. A **Portaria MTE 2.041/2026 não apareceu em nenhuma fonte**; não tratar como existente.
2. A transição de **8h24** (liminar do STF) **não estava** no documento. Ela muda o limite diário na fase de 42h: sem ela, 42h em 5 dias é impossível.
3. O regime compensatório do **§ 2º** é por **mês-calendário**, não por "quatro semanas".
4. O documento dizia que jornada acima de 8h exige regime de compensação; durante a transição de 42h isso tem a exceção da liminar (L9).
5. Feriado no comércio **exige convenção coletiva** (Portaria 1.316/2026). Isso não constava.

**Pendências jurídicas que travam "validade":** referendo da liminar (L9); ato do MTE sobre distribuição de folgas (L11); convenção coletiva de cada cliente. Por isso o produto mantém o status **"pendente de confirmação"** até o cliente declarar que revisou a convenção dele.

---

## 2. Catálogo de regras do motor

**Severidades:** `erro` (escala inválida), `aviso` (conferir), `info`. **Implementado:** ✅ já no protótipo · 🟡 parcial · ⬜ a fazer.

### 2.1 Jornada e repouso
| ID | Regra | Parâmetros | Fonte | Estado |
|---|---|---|---|---|
| J01 | Mínimo de folgas por semana, por data de vigência | 1 (até 15/12/2026) · 2 (depois) | L2, L3 | ✅ |
| J02 | Teto semanal por data | 44 · 42 · 40 h | L3 | ✅ |
| J03 | Semana que atravessa a virada usa o regime mais rígido | — | decisão de produto | ✅ |
| J04 | Jornada diária máxima | 8h; 8h24 na fase de 42h (liminar); até 10h com compensação válida | L1, L8, L9 | 🟡 falta 8h24 |
| J05 | Máximo de dias seguidos | 6 | L21 | ✅ |
| J06 | Descanso entre jornadas | 11h | L21 | ✅ |
| J07 | Intervalo no turno | 15 min / 1h / 30 min com convenção | L20 | ✅ |
| J08 | Regime compensatório: média de 2 folgas no **mês-calendário**, ao menos 1 por semana | exige instrumento coletivo | L7 | 🟡 hoje usa o período, não o mês |
| J09 | Jornada contratual menor que o teto não aumenta | por funcionário | L5 | ✅ |
| J10 | Contrato ≤ 40h: ganha o 2º repouso sem reduzir horas | por funcionário | L5 | ✅ (pelo teto) |
| J11 | Distribuição das 2 folgas: consecutivas ou separadas; um dos dias preferencialmente domingo | configurável | L2 | ⬜ preferência de domingo |
| J12 | Média mensal de horas e divisores | 220/210/200 | L10 | ✅ (resumo) |

### 2.2 Domingos e feriados
| ID | Regra | Fonte | Estado |
|---|---|---|---|
| D01 | 1 domingo de folga a cada 3 (comércio) | L16 | ✅ |
| D02 | **Mulher: nenhum par de domingos seguidos trabalhados** (revezamento quinzenal) | L14 | 🟡 hoje é marcação manual; automatizar pelo campo sexo |
| D03 | Feriado trabalhado: aviso | — | ✅ |
| D04 | **Comércio: feriado trabalhado sem convenção = erro** | L17 | ⬜ |
| D05 | Feriados nacionais automáticos; estaduais e municipais cadastrados por estabelecimento | — | ⬜ |
| D06 | Trabalho em feriado: pagamento em dobro ou folga compensatória (informativo no resumo) | L17 | ⬜ |

### 2.3 Proteção por perfil (sexo, idade, vínculo)
| ID | Regra | Fonte | Estado |
|---|---|---|---|
| P01 | Mulher: revezamento quinzenal de domingo (D02) | L14 | ⬜ automático |
| P02 | Menor de 18: **proibido** turno que cruze 22h às 5h | L18 | ⬜ |
| P03 | Menor de 18: máx. 8h por dia e **sem prorrogação/hora extra** | L18 | ⬜ |
| P04 | Menor de 18: intervalo entre jornadas de 11h | L18 | ✅ (regra geral) |
| P05 | Menor com 2 empregos: somar horas | L18 | ⬜ (aviso manual) |
| P06 | Aprendiz: máx. 6h por dia (8h se fundamental completo); sem compensação | L19 | ⬜ |
| P07 | Gestante e lactante: alertas informativos (lactante tem 2 pausas de 30 min; avaliar função e turno com o médico) | CLT art. 396 | ⬜ info |
| P08 | PCD e estudante: preferências de turno, sem regra legal específica de escala | — | ⬜ preferência |
| P09 | Idade calculada pela data de nascimento (vira 18 no meio do período) | — | ⬜ |

> **Sobre "sexo e folgas":** o motor usa o campo **sexo apenas onde a lei diferencia** (art. 386). O campo é opcional, protegido por LGPD, e a regra pode ser desligada por empresa quando uma convenção coletiva a substituir.

### 2.4 Trabalho noturno
| ID | Regra | Fonte | Estado |
|---|---|---|---|
| N01 | Calcular horas noturnas do turno (22h às 5h) | L22 | ⬜ |
| N02 | Hora noturna reduzida: 7h de relógio contam como 8h | L22 | ⬜ |
| N03 | Adicional noturno de 20% no resumo de custo | L22 | ⬜ |
| N04 | Menor no turno noturno = erro (P02) | L18 | ⬜ |

### 2.5 Regimes especiais (fora do 5×2 puro)
| ID | Regime | Tratamento | Fonte | Estado |
|---|---|---|---|---|
| R01 | **12x36** | Motor próprio; não converter para 5×2 | L10, CLT art. 59-A | ⬜ fase 3 |
| R02 | **Turnos ininterruptos de revezamento** | 6h por dia, salvo convenção | L10 | ⬜ fase 3 |
| R03 | **Trabalho parcial** | Jornada contratual menor + 2º repouso | L5 | 🟡 pelo campo de contrato |
| R04 | **Doméstico** | LC 150/2015, lido à luz dos novos limites | secundária | ⬜ fase 3 |
| R05 | **Rural** | Regras próprias de noturno | secundária | ⬜ fase 3 |
| R06 | **Diplomado art. 8º** | Isento de controle de jornada | L12 | ⬜ fase 2 |
| R07 | **MEI, ME, EPP** | Aguarda lei complementar | L13 | ⬜ acompanhar |
| R08 | **Categorias com jornada própria** (bancário, vigilante, etc.) | Perfil de regras por categoria | convenções | ⬜ fase 3 |

### 2.6 Cálculo
Hora extra, adicional noturno, valor do domingo e feriado, DSR e banco de horas: **estimativa**, nunca folha oficial. A integração com folha/ponto fica para depois.

---

## 3. Produto: o que o sistema precisa ter

### 3.1 Quem usa
| Perfil | O que faz |
|---|---|
| **Dono** | Contrata, vê custo e conformidade, aprova a escala, gerencia usuários e plano |
| **Gerente / encarregado** | Monta e edita a escala da sua unidade, responde pedidos de troca |
| **RH / contador** | Vê tudo, exporta, confere regras e horas |
| **Funcionário** | Vê a própria escala no celular, pede troca ou folga, confirma ciência |
| **Equipe de suporte (interno)** | Acessa o backoffice com trilha de auditoria |

### 3.2 Módulos
**Essencial (precisa estar no lançamento)**
1. **Cadastro e login:** e-mail e senha, link mágico, Google; recuperação de senha; sessão segura.
2. **Empresas e unidades:** CNPJ, atividade (comércio, indústria, serviços…), cidade e UF (define feriados), horário de funcionamento por dia.
3. **Equipe:** nome, função, contato, nascimento, sexo (opcional), tipo de vínculo, jornada contratual, salário, preferências (turno, folga fixa), flags (aprendiz, gestante, lactante, diplomado art. 8º).
4. **Turnos e cobertura:** modelos de turno, mínimo de pessoas por turno, por dia da semana e por função.
5. **Geração por IA:** monta a escala do período respeitando regras e preferências; mostra o que não conseguiu cumprir (déficit de cobertura).
6. **Quadro de escala:** edição rápida (clique, teclado), desfazer e refazer, copiar semana, arrastar turno.
7. **Conformidade em tempo real:** alertas com base legal, severidade, correção sugerida e botão "corrigir com IA".
8. **Pedidos em linguagem natural:** "Ana folga sábado", "Diego só de tarde na próxima semana". Usa Claude via servidor.
9. **Publicação e aprovação:** rascunho, em aprovação, publicada. A escala publicada fica travada e versionada. Só publica com zero erros, ou com justificativa registrada.
10. **Portal do funcionário (PWA):** escala do mês, avisos de alteração, ciência.
11. **Notificações:** e-mail e WhatsApp quando a escala for publicada ou alterada.
12. **Exportar:** PDF para afixar no mural, planilha Excel, link para compartilhar.
13. **Auditoria:** quem mudou o quê e quando; trilha imutável.
14. **Planos e cobrança:** teste grátis, assinatura por faixa de funcionários, nota e cancelamento.
15. **LGPD:** termo de uso, política de privacidade, consentimento, exportar e excluir dados.

**Importante (logo depois)**
16. **Ausências:** férias, atestado, licença, folga compensatória; o motor trata como indisponível.
17. **Trocas de turno** entre funcionários, com aprovação e revalidação.
18. **Banco de horas** com saldo por funcionário e alerta de vencimento.
19. **Custo estimado** por período, unidade e função.
20. **Multiunidade:** visão consolidada do dono e escalas por filial.
21. **Modelos de escala** reutilizáveis e rodízios (ex.: sábado alternado).
22. **Histórico de regras:** o cliente vê qual versão da regra valeu em cada escala.

**Depois**
23. Integração com ponto eletrônico e folha; 24. 12x36 e turnos ininterruptos; 25. app nativo; 26. previsão de demanda por histórico de vendas; 27. API pública e webhooks; 28. marketplace de contadores.

### 3.3 Experiência (princípios)
- **Rápido:** montar uma escala de 10 pessoas em menos de 1 minuto; validação sem recarregar a página.
- **Simples:** nenhum campo jurídico no caminho principal. As regras ficam em "Regras", com padrão seguro.
- **Honesto:** quando a regra é incerta, o sistema diz "pendente" e mostra a fonte. Nunca promete "juridicamente válido".

---

## 4. Multilogin e multiempresa

### 4.1 Modelo
- **Conta (usuário)** pode pertencer a **várias empresas**, com um papel em cada uma (tabela de vínculos).
- **Empresa (tenant)** tem várias **unidades**. Todo dado de negócio carrega o identificador da empresa.
- **Isolamento por RLS** (segurança por linha do Postgres): nenhuma consulta enxerga dados de outra empresa, nem por falha do código da aplicação.

### 4.2 Papéis e permissões
| Ação | Dono | Admin | Gerente | RH | Funcionário |
|---|:-:|:-:|:-:|:-:|:-:|
| Gerenciar plano e cobrança | ✅ | | | | |
| Gerenciar usuários e convites | ✅ | ✅ | | | |
| Editar regras da empresa | ✅ | ✅ | | | |
| Cadastrar equipe | ✅ | ✅ | unidade | ✅ | |
| Editar escala | ✅ | ✅ | unidade | | |
| Publicar escala | ✅ | ✅ | com aprovação | | |
| Ver custo e salários | ✅ | ✅ | | ✅ | |
| Ver escala | todas | todas | unidade | todas | só a própria |
| Exportar | ✅ | ✅ | unidade | ✅ | própria |
| Ver trilha de auditoria | ✅ | ✅ | | ✅ | |

### 4.3 Autenticação
E-mail e senha, link mágico, Google. **Convite por e-mail** com papel e unidade. **MFA** opcional para dono e admin. Troca de empresa no topo da tela. Funcionário entra pelo mesmo login, com acesso só à própria escala. Salário e dados sensíveis ficam em tabelas com política mais restrita.

---

## 5. Arquitetura

```
Navegador (Next.js)  ──►  Vercel (Next.js App Router, TypeScript)
   │  motor de regras (TS) roda aqui      │   rotas de API e Server Actions
   │  validação instantânea               │   Claude API (pedidos em texto)  [chave só no servidor]
   │                                      │   geração pesada (função com limite maior)
   └──────────────►  Supabase  ◄──────────┘
                      Auth · Postgres + RLS · Realtime · Storage · Cron/Edge Functions
Serviços externos: Resend (e-mail) · WhatsApp (Z-API / Meta Cloud) · Asaas ou Stripe (cobrança)
                   BrasilAPI (feriados nacionais) · Sentry (erros) · GitHub Actions (CI)
```

### 5.1 Decisões
| Tema | Decisão | Motivo |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript** | Padrão na Vercel; SSR, rotas de API e PWA |
| Motor de regras | **Pacote TypeScript único**, usado no cliente e no servidor | Feedback instantâneo na tela e **autoridade no servidor** na hora de publicar |
| Geração da escala | Otimização local (já testada, ~1 s para 8 pessoas × 4 semanas). Para equipes grandes, roda em **Web Worker**; acima disso, função no servidor | Não travar a tela |
| IA conversacional | **Claude via API**, no servidor, com *tool use* para devolver ações estruturadas ("folga fixa sábado") | O modelo **interpreta**; o motor **decide e valida**. A IA nunca "inventa" regra |
| Banco | **Supabase Postgres**, migrações versionadas no repositório | Revisão e reprodutibilidade |
| Segredos | Variáveis de ambiente na Vercel; chave de serviço **nunca** no navegador | Segurança |
| Ambientes | Local, *preview* por pull request, produção; um projeto Supabase por ambiente | Testar sem tocar clientes |
| Regras versionadas | Tabela de **conjuntos de regras** com vigência e fonte; escala publicada guarda a versão usada | Auditoria e atualização legal sem refazer código |

### 5.2 Plano do Supabase
O plano gratuito serve para **desenvolver e testar**. Para **vender**, é necessário o plano **Pro**: backups diários, sem pausa por inatividade, limites maiores e suporte. **Não colocar dados reais de clientes no plano gratuito.**

---

## 6. Modelo de dados (principais tabelas)

| Tabela | Conteúdo |
|---|---|
| `organizations` | empresa (tenant): nome, CNPJ, atividade, plano, status |
| `profiles` | dados do usuário (liga em `auth.users`) |
| `memberships` | usuário × empresa × papel × unidade |
| `invitations` | convites pendentes |
| `units` | unidade: cidade, UF, horário de funcionamento |
| `employees` | funcionário (ver 3.2), com dados sensíveis separados |
| `shift_templates` | modelos de turno: horário, intervalo, cor |
| `coverage_rules` | mínimo de pessoas por turno, dia e função |
| `rule_sets` | regras da empresa: versão, vigência, parâmetros, fonte, confirmação |
| `holidays` | feriados por empresa, unidade ou nacional |
| `schedules` | período, unidade, status (rascunho, aprovação, publicada), versão |
| `assignments` | escala: funcionário × data × turno ou folga |
| `absences` | férias, atestado, licença |
| `swap_requests` | trocas e pedidos de folga |
| `bank_ledger` | movimentos do banco de horas |
| `violations_snapshot` | fotografia da conformidade na publicação |
| `audit_log` | trilha imutável |
| `notifications` | fila de e-mail e WhatsApp |
| `subscriptions` | plano, faixa, status de pagamento |

Toda tabela de negócio tem `organization_id` e política RLS: *"só linhas das empresas em que o usuário tem vínculo"*. O papel define escrita. Dados de salário têm política própria.

---

## 7. Segurança e LGPD
- **Dados pessoais sensíveis:** sexo, nascimento e flags de gestante e lactante são dado pessoal (gestação é dado de saúde). Coletar **só o necessário**, com finalidade clara, acesso restrito e consentimento registrado.
- **Direitos do titular:** exportar e excluir dados do funcionário; retenção definida.
- **Contrato:** o cliente é o controlador; nós somos o operador. Termo de uso, política de privacidade e contrato de tratamento.
- **Técnico:** RLS em todas as tabelas, segredos fora do código, logs sem dado pessoal, backups, trilha de auditoria imutável, limite de tentativas de login.
- **Responsabilidade:** o termo deve dizer que o sistema **apoia** a conformidade e **não substitui** contador ou advogado. As regras mostram fonte e data de verificação.

---

## 8. Estratégia de testes
| Camada | O que testar | Ferramenta |
|---|---|---|
| Regras | Cada regra do catálogo, com os exemplos numéricos do documento e da EC | testes unitários |
| Gerador | Propriedade: para qualquer equipe e cobertura viável, nenhum erro; inviável, déficit declarado | testes de propriedade |
| Banco | **Isolamento entre empresas** (usuário da empresa A nunca lê a B), papéis, convites | testes de RLS no Postgres |
| API | Autorização, limites, entradas inválidas | testes de integração |
| Telas | Fluxos de ponta a ponta: cadastrar, gerar, editar, ver alerta, publicar | Playwright |
| Carga | Gerador com 50 e 200 funcionários | benchmark |
| Jurídico | **Revisão por advogado trabalhista** do catálogo de regras antes do lançamento | checklist com data |
| Segurança | Verificadores do Supabase (RLS, índices), varredura de dependências | avisos de segurança do projeto |

**Regra de trabalho:** nenhuma etapa fecha sem teste automatizado verde. Cada regra nova entra com teste que a quebra.

---

## 9. Monetização (hipótese para validar)
- **Teste grátis** de 14 dias, sem cartão.
- **Assinatura mensal por faixa de funcionários** (por exemplo até 10, 30, 100, 300, acima sob consulta), com unidades ilimitadas nas faixas altas.
- **Complementos:** WhatsApp, multiunidade, integração com ponto e folha.
- **Cobrança no Brasil:** Pix, boleto e cartão (Asaas ou Stripe), com nota fiscal.
- **Parceria com contadores:** painel multiempresa para escritório contábil, que traz muitos clientes de uma vez.

*(Preços não definidos nesta análise; dependem de pesquisa de mercado.)*

---

## 10. Roadmap

| Fase | Entrega | Pronto quando |
|---|---|---|
| **0 · Fundação** | Projeto Next.js, Supabase com migrações e RLS, login, empresas e convites, CI | usuário cria empresa, convida outro, e **o isolamento é provado por teste** |
| **1 · MVP vendável** | Equipe, turnos, cobertura, gerador, quadro, alertas, pedidos em texto, publicar, exportar, portal do funcionário, auditoria | um cliente real monta e publica uma escala sem ajuda |
| **2 · Comercial** | Planos e cobrança, e-mail e WhatsApp, ausências, trocas, banco de horas, custo, LGPD completa | cobrança automática e suporte funcionando |
| **3 · Escala de verdade** | Regras de proteção (sexo, menores, aprendiz, noturno), multiunidade, 12x36, turnos ininterruptos, categorias | catálogo da seção 2 inteiro ✅ e revisado por advogado |
| **4 · Crescimento** | Integração com ponto e folha, painel de contador, API | contas de escritório contábil ativas |

---

## 11. Riscos e decisões em aberto
| Risco ou decisão | Plano |
|---|---|
| **A regra ainda muda** (referendo da liminar, ato do MTE, convenções) | Regras versionadas com vigência; aviso aos clientes; status "pendente" |
| **Responsabilidade jurídica** | Termo claro, fonte em cada alerta, revisão por advogado, nunca afirmar "válido" sem confirmação |
| **Dados sensíveis (LGPD)** | Minimizar, restringir, registrar consentimento |
| **Gerador inviável** (poucos funcionários) | Mostrar o déficit e sugerir contratar ou reduzir cobertura; **nunca** violar regra para fechar a escala |
| **Custo de IA** | Claude só para interpretar pedidos e explicar; o gerador é local e gratuito |
| **Plano gratuito do Supabase** | Só para desenvolvimento; Pro antes do primeiro cliente |
| **Nome, domínio e marca** | A decidir |
| **Preço** | A validar com clientes |

---

## 12. Fontes
- EC 141/2026, texto no [Planalto](https://planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc141.htm).
- [Senado Notícias, 13/11/2026](https://www12.senado.leg.br/noticias/materias/2026/11/13/senado-aprova-fim-da-6x1-e-garante-dois-dias-de-descanso-semanal) e [Agência Brasil](https://agenciabrasil.ebc.com.br/politica/noticia/2026-10/congresso-promulga-emenda-do-fim-da-6x1-escala-5x2-comeca-em-60-dias).
- [IOB](https://noticias.iob.com.br/fim-da-jornada-6x1-o-que-muda/), [Senior](https://documentacao.senior.com.br/exigenciaslegais/noticias/trabalhista-previdenciaria/2026/2026-10-19-trabalhista-emenda-constitucional-no-141-2026-promulgada-emenda-constitucional-que-reduz-a-jornada-de-trabalho) e [Barbieri Advogados](https://www.barbieriadvogados.com/escala-6x1/) (decreto, liminar do STF, divisores).
- Art. 386: [Pontotel](https://www.pontotel.com.br/artigo-386-clt/) e [TRT-3](https://portal.trt3.jus.br/internet/conheca-o-trt/comunicacao/noticias-juridicas/mulher-deve-ter-garantido-descanso-dominical-a-cada-15-dias).
- Feriados no comércio: [Portaria MTE 1.316/2026](https://www.legisweb.com.br/legislacao/?id=498446) e [Agência Gov](https://agenciagov.ebc.com.br/noticias/202607/portaria-regulamenta-o-trabalho-no-comercio-durante-os-feriados).
- Menores: [CLT, capítulo IV](https://www.legjur.com/legislacao/nivel/dcl_00054521943/-capitulo-iv-da-protecao-do-trabalho-do-menor) (fonte de terceiros; conferir no Planalto).
- [CLT no Planalto](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm), [Lei 605/1949](https://www.planalto.gov.br/ccivil_03/leis/l0605.htm) e [Lei 10.101/2000](https://www.planalto.gov.br/ccivil_03/leis/l10101.htm).
