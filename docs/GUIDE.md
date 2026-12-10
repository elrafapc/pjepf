# Guia do PJ&PF

Guia de uso e regras de negócio do app. As regras vêm do código (`src/domain/`) e das decisões registradas em `DECISIONS.md`; cada uma traz o número da decisão (ADR) entre parênteses. Os valores dos exemplos são fictícios.

> Status: itens marcados **(em breve)** ainda não estão no app.

Este guia também está dentro do app, em **Ajuda**: no computador, no topo, ao lado do ícone de olho (abre em outra aba); no celular, em **Mais → Ajuda**; e antes de entrar, no link **Como funciona** da tela de login. Não precisa de senha para ler, porque ele não mostra dados de ninguém (ADR-046).

---

## 1. Guia rápido

O PJ&PF organiza o dinheiro de quem recebe pela empresa (CNPJ) e pela pessoa física. Ele mostra quanto entra, quanto sai, quanto está em cada conta e o que sobra no mês.

**Fluxo do mês em 5 passos**

1. **Planejar.** Em *Mês → Plano*, veja os grupos do orçamento (Fixos, Cartões, Dia a dia, Poupança, Outros) e ajuste o mês até o destinado somar a renda pessoal, sem sobrar nem faltar um centavo (ADR-030, ADR-043).
2. **Lançar as entradas PJ.** Em *Mês → Entradas*, marque as receitas e os custos do CNPJ quando forem recebidos ou pagos. Eles movem a **Conta PJ** (ADR-031).
3. **Distribuir pró-labore e lucro.** Marque o pró-labore como recebido (vai da Conta PJ para a conta corrente) e registre cada distribuição de lucro que tirar da empresa (ADR-031).
4. **Lançar os gastos.** Pelo botão **+ Gasto**: à vista (débito ou Pix) ou no cartão (ADR-020, ADR-042, ADR-044). Em *Mês → Saídas*, marque as contas fixas e outras saídas quando pagar (ADR-018); em *Mês → Cartões*, pague as faturas (ADR-022).
5. **Fechar o mês.** Toque em **Fechar mês**, veja o que ficou sem pagar e mova o que sobrou para uma caixinha (ADR-032). Um mês fechado fica somente leitura na tela Mês até ser reaberto (ADR-040).

---

## 2. Conceitos

### 2.1 Contas


| Conta              | O que é                                                                                                           | Regra                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **Conta corrente** | Onde cai a renda pessoal e de onde saem o dia a dia, as contas fixas, as outras saídas e os pagamentos de fatura. | Saldo = saldo inicial + movimentos. O saldo nunca é digitado por cima (ADR-007).                                    |
| **Conta PJ**       | O dinheiro da empresa: receitas entram; custos, pró-labore e distribuições saem. Uma por lar.                   | Criada com o saldo atual do banco (ADR-031).                                                                         |
| **Caixinhas**      | Reservas (ex.: "Reserva de emergência"), com banco e meta.                                                        | Recebem depósitos da conta corrente e rendimentos. Resgate volta para a conta corrente e exige um motivo (ADR-007). |
| **Cartões**       | Cartões de crédito, com dia de fechamento e dia de vencimento.                                                   | Cada compra cai numa fatura (ADR-008, ADR-022).                                                                      |

Cada conta tem uma **cor**, que ajuda a ver de onde o dinheiro sai ou para onde vai. A conta sempre aparece também pelo nome: a cor nunca é o único sinal (ADR-041).

### 2.2 Renda pessoal × receita do CNPJ

- **Receita do CNPJ**: o que a empresa fatura. Entra na Conta PJ quando recebida (ADR-031).
- **Lucro do CNPJ**: receitas − custos do CNPJ, com o pró-labore incluído nos custos. Na aba Entradas ele aparece como **Saldo final previsto** (ADR-031).
- **Renda pessoal**: pró-labore + lucro do CNPJ. É a base do planejamento e dos itens em % da renda (ADR-026, ADR-027).
- **Entradas pessoais** (ex.: um reembolso): dinheiro que cai direto na conta corrente, fora da empresa. **Não** entram na renda pessoal, no lucro nem na base dos itens em % (ADR-016).

Exemplo: receita de R$ 10.000,00 e custos de R$ 3.000,00, sendo R$ 1.000,00 de pró-labore.

- Lucro do CNPJ = 10.000 − 3.000 = **R$ 7.000,00**
- Renda pessoal = 1.000 + 7.000 = **R$ 8.000,00**

Esses valores são os **previstos** no mês: não dependem de o dinheiro já ter entrado.

### 2.3 Os três números de fim de mês


| Número                            | Onde aparece                                              | A pergunta que responde                                               |
| ---------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| **Saldo econômico**               | Pílula no Início e cartão no fim de*Mês → Plano*     | O plano do mês cabe na renda? (ADR-027)                              |
| **Saldo da conta**                 | Início, Contas e*Mês → Entradas*                       | Quanto há na conta agora? (ADR-007)                                  |
| **Saldo projetado no fim do mês** | Início (cartão Conta corrente) e topo de*Mês → Plano* | Quanto vai sobrar na conta corrente no último dia do mês? (ADR-025) |

Os três costumam ser diferentes, e isso é esperado.

**Saldo econômico** = renda pessoal − tudo o que está previsto no mês (ADR-027, ADR-030). O previsto soma:

- os itens de saída dos grupos como Fixos e Outros, pagos ou não;
- as faturas de cartão que vencem no mês;
- o envelope inteiro do Dia a dia;
- tudo o que foi destinado à Poupança.

Entradas pessoais não entram na conta (ADR-016).

Exemplo: renda pessoal de R$ 8.000,00; previsto: Fixos 2.500 + Cartões 1.200 + Dia a dia 2.000 + Poupança 1.500 = 7.200. Saldo econômico = **R$ 800,00**.

**Saldo projetado no fim do mês** (ADR-025):

> saldo de **hoje** na conta corrente
>
> + entradas a receber (pró-labore ainda não recebido, entradas pessoais ainda não recebidas e lucro ainda não distribuído)
>   − saídas a pagar (itens de saída pendentes e o que falta nas faturas que vencem no mês)
>   − envelope restante do Dia a dia (nunca menos que zero)
>   − poupança que ainda falta transferir (nunca menos que zero)

Exemplo, no meio do mesmo mês:


| Linha                                                               | Valor           |
| ------------------------------------------------------------------- | --------------- |
| Saldo atual da conta corrente                                       | R$ 3.500,00     |
| + Entradas a receber (pró-labore 1.000 + lucro a distribuir 3.000) | R$ 4.000,00     |
| − Saídas a pagar (itens 2.500 + faturas 1.200)                    | −R$ 3.700,00   |
| − Dia a dia restante (envelope 2.000, gasto 500)                   | −R$ 1.500,00   |
| − Poupança a transferir (destinado 1.500, já transferido 500)    | −R$ 1.000,00   |
| **Saldo projetado**                                                 | **R$ 1.300,00** |

Se o resultado for negativo, aparece "▲ Vai faltar R$ X". A projeção precisa de uma conta corrente cadastrada.

### 2.4 Dia a dia (envelope)

O valor destinado ao grupo **Dia a dia** no mês é o **envelope**: quanto dá para gastar no cotidiano (ADR-030). O padrão inicial é R$ 6.000,00.

- **Gasto do dia a dia**: despesa à vista com categoria, lançada pelo **+ Gasto** (ADR-020). Compras no cartão ficam no grupo Cartões, e contas pagas pela aba Saídas ficam no grupo delas.
- **Envelope restante** = envelope − gasto do dia a dia. Quando fica negativo, o Início mostra "▲ Passou R$ X do envelope".

**Ritmo semanal** (ADR-047): o envelope é dividido pelas semanas do mês, para perceber cedo quando o gasto está alto.

- A semana vai de segunda a domingo e é cortada no começo e no fim do mês.
- **Limite da semana** = envelope × dias da semana dentro do mês ÷ dias do mês. A última semana fica com a diferença de arredondamento, para a soma dar exatamente o envelope.
- Contam só os gastos do dia a dia à vista (débito ou Pix), pela data. Compra no cartão não entra.
- O que sobra ou passa numa semana **não** muda o limite das outras. O quanto resta no mês continua aparecendo à parte.
- Status: "Dentro do ritmo" enquanto o gasto não passa do limite; depois, "Acima do ritmo em R$ X".

Exemplo, dez/2026 com envelope de R$ 6.000,00:


| Semana    | Dias | Limite          |
| --------- | ---- | --------------- |
| 01–06/12 | 6    | R$ 1.161,29     |
| 07–13/12 | 7    | R$ 1.354,84     |
| 14–20/12 | 7    | R$ 1.354,84     |
| 21–27/12 | 7    | R$ 1.354,84     |
| 28–31/12 | 4    | R$ 774,19       |
| **Total** | 31   | **R$ 6.000,00** |

### 2.5 Não identificado

É a diferença entre o que o app registrou e o que o banco mostra, ou seja, o que deixou de ser lançado. Surge quando você informa o saldo real em **Conferir saldo** ou o valor real da fatura em **Informar fatura real**: o app cria um ajuste com a diferença (ADR-009).

O **Não identificado no mês**, no Início, soma (ADR-036):

- os ajustes da **conta corrente** com data no mês;
- os ajustes de **cartão** nas faturas que vencem no mês.

Os ajustes da Conta PJ **não** entram. Ajustes de sinais opostos se anulam, e o quadro some quando a soma é zero. Ele fica destacado quando passa de **5% do envelope**, para mais ou para menos.

---

## 3. Regras de negócio

### 3.1 Valores e arredondamento

- Todo valor é guardado em **centavos inteiros**; a formatação (R$ 1.234,56) só acontece na tela (ADR-005).
- Contas que dão fração de centavo arredondam para o centavo mais próximo, e meio centavo vai para cima. Ex.: 10% de R$ 1.234,55 = R$ 123,455 → **R$ 123,46** (ADR-005).
- Nada que é calculado fica guardado: saldos, faturas, valores de itens em %, orçamento e projeção são refeitos a partir dos lançamentos e do plano (ADR-007, ADR-025).
- Os meses aparecem como "dez/2026".

### 3.2 Recorrências (itens do mês)

Um item do plano pode ser **todo mês** ou **só uma vez** (avulso). O recorrente tem mês inicial e, se quiser, mês final; sem mês final, repete para sempre (ADR-006).

**Qual valor vale em um mês** (ADR-006):

1. o valor alterado **só naquele mês**, se houver;
2. senão, a alteração "a partir de" mais recente até aquele mês;
3. senão, o valor padrão.


| Ação (tocando no valor)        | O que muda                                                                                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Só este mês**                | Só o mês escolhido.                                                                                                                                      |
| **A partir deste mês**          | Este mês e os seguintes, até a próxima alteração já registrada. Meses que têm valor "só este mês" continuam com ele. Meses anteriores não mudam. |
| **Encerrar a partir deste mês** | O item deixa de aparecer deste mês em diante; os anteriores ficam. Não vale no próprio mês inicial do item.                                            |

- Item recorrente não é apagado, só encerrado. Avulso tem **Excluir**; se já estava pago, o lançamento na conta é desfeito junto (ADR-021).
- Renomear um item recorrente muda o nome em todos os meses (ADR-021).
- Contas fixas e outras saídas podem ter **dia de vencimento** (1 a 31). Dia que não existe no mês vale como o último dia. O vencimento é definido na criação e ainda não pode ser trocado (ADR-038).
- Editar um mês nunca muda outro; mudanças de valor valem sempre "a partir de um mês" (ADR-006).
- **Marcar como pago ou recebido** cria o lançamento na conta, com o valor daquele momento e a data de hoje. Mudar o valor depois não muda o lançamento: desmarque e marque de novo (ADR-017, ADR-018).

### 3.3 Itens percentuais (ex.: dízimo)

Um item **recorrente** de custo do CNPJ ou de saída pessoal pode ser um **valor fixo** ou um **% de uma base** (ADR-026).


| Tipo de item                                       | Bases possíveis               |
| -------------------------------------------------- | ------------------------------ |
| Custo do CNPJ                                      | Receita do CNPJ                |
| Despesa fixa ou outra saída                       | Lucro do CNPJ ou Renda pessoal |
| Receita do CNPJ, entrada pessoal e qualquer avulso | Só valor fixo                 |

- **Valor do mês** = % × base daquele mês. Se a base for negativa (prejuízo), o valor é R$ 0,00. Quando a base muda, o item muda junto.
- Exemplos: imposto de 6% sobre receita de R$ 10.000,00 = **R$ 600,00**; dízimo de 10% sobre renda pessoal de R$ 8.000,00 = **R$ 800,00**.
- Se a base mudar depois de o item estar pago, o lançamento na conta continua com o valor pago, mas a linha do mês passa a mostrar o valor recalculado. Para acertar a conta, desmarque e marque de novo.
- Não existe "Só este mês" com outro valor. Há **Pular este mês** (vale R$ 0,00 só naquele mês; "Voltar a calcular este mês" desfaz) e **Alterar % a partir deste mês** (ADR-026).
- Fixo ou %, e a base, são escolhidos na criação e não mudam.
- Não há dízimo pronto no app: quem quiser cria um item em % em *Mês → Saídas* (ADR-026).

### 3.4 Plano por grupos (orçamento)

**Base** = renda pessoal prevista do mês (ADR-027).

**Grupos iniciais** (ADR-030):


| Grupo     | Padrão     | Previsto                               | Pago                             |
| --------- | ----------- | -------------------------------------- | -------------------------------- |
| Fixos     | 30,6%       | itens de saída do grupo               | itens marcados como pagos        |
| Cartões  | 12,6%       | faturas que vencem no mês             | pagamentos dessas faturas        |
| Dia a dia | R$ 6.000,00 | o próprio envelope                    | gasto do dia a dia               |
| Poupança | 35,2%       | o próprio valor destinado (é a meta) | depósitos nas caixinhas no mês |
| Outros    | 0%          | itens de saída do grupo               | itens marcados como pagos        |

Para cada grupo (ADR-027):

- **Destinado**: o quanto o plano separa para ele.
- **Previsto**: o quanto ele já tem de compromisso.
- **Pago**: o que já saiu.
- **Sobra** = destinado − previsto. Se o previsto passa do destinado, aparece "▲ R$ X acima do destinado".

**Padrão e valor do mês** (ADR-030):

- O padrão de cada grupo é em % da renda (uma casa decimal) ou em R$. Em R$, não muda quando a renda muda.
- Um mês sem ajuste segue o padrão. Ao salvar um ajuste (ou usar "Mandar para a Poupança"), o mês passa a ter valores próprios para **todos** os grupos e deixa de acompanhar o padrão, até você tocar em **Usar o planejamento padrão**.
- Dá para criar, renomear e arquivar grupos de itens (ex.: "Viagens"). Cartões, Dia a dia e Poupança não podem ser arquivados.
- O grupo de uma saída é escolhido ao criar o item e ainda não pode ser trocado. Item sem grupo, ou com grupo arquivado, cai em Fixos (despesa fixa) ou Outros (outra saída).

**O mês fecha em centavos** (ADR-043):

- O mês está completo quando a soma dos destinados é **igual à renda pessoal até o centavo**. O que vale são os reais; a porcentagem é só exibição. Um grupo definido em R$ mostra a % com duas casas.
- Quando as porcentagens e valores digitados fecham 100% exatos mas o arredondamento deixa um centavo sobrando ou faltando, o app põe a diferença na Poupança (ou, se ela estiver em R$, no maior grupo em %).
- Na tela de ajuste, o total mostra um destes:
  - "Total 100,0% · R$ 0,00 sem destino" (pode salvar);
  - "▲ Sobram R$ X sem destino";
  - "▲ Faltam R$ X: o destinado passa da renda pessoal".
- **Salvar** só funciona com o mês completo. Sem renda pessoal positiva não há o que salvar.

**Atalhos**


| Botão                                      | Onde                                                                  | O que faz                                                                                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Completar** / **Completar com Poupança** | Ajuste do mês, quando o total não fecha                             | Define a Poupança em R$ = renda pessoal − os outros grupos (nunca abaixo de zero). Também reduz a Poupança se o plano passou da renda (ADR-043). |
| **Cobrir faltas (sai da Poupança)**        | Ajuste do mês, quando algum grupo tem previsto maior que o destinado | Sobe cada um desses grupos até o previsto e tira o mesmo total da Poupança, nunca abaixo de zero (ADR-030).                                        |
| **Mandar para a Poupança**                 | Aba Plano, ao lado de "Sem destino: R$ X"                             | Soma o que está sem destino à Poupança e salva na hora (ADR-030).                                                                                 |

Se o destinado passar da renda, a aba Plano mostra "▲ Destinado passa da renda pessoal em R$ X". Poupança abaixo do padrão aparece como "Abaixo da meta".

Exemplo: renda pessoal de R$ 8.000,00; Fixos 30,6% = 2.448,00; Cartões 12,6% = 1.008,00; Dia a dia 2.000,00; Outros 0. Tocar em **Completar** define a Poupança em **R$ 2.544,00**, e o mês fecha.

### 3.5 Conta PJ (receitas, custos, pró-labore e distribuições)


| Lançamento                       | Efeito (ADR-031)                                               |
| --------------------------------- | -------------------------------------------------------------- |
| Receita do CNPJ recebida          | Entra na**Conta PJ**.                                          |
| Custo do CNPJ pago                | Sai da**Conta PJ**.                                            |
| Pró-labore recebido              | **Transferência**: sai da Conta PJ e entra na conta corrente. |
| Distribuição de lucro           | **Transferência** da Conta PJ para a conta corrente.          |
| Entrada pessoal recebida          | Entra na conta corrente (ADR-017).                             |
| Despesa fixa ou outra saída paga | Sai da conta corrente (ADR-018).                               |

- Desmarcar um item apaga o lançamento; numa transferência, os dois lados.
- Sem Conta PJ, marcar um item do CNPJ é recusado: "Cadastre a Conta PJ em Contas para registrar receitas, custos e distribuições." O pró-labore e as distribuições também precisam da conta corrente.
- **Distribuições**: quantas quiser no mês, de qualquer valor, desde que caibam no saldo da Conta PJ. São editadas e excluídas só em *Mês → Entradas*.
- **Valor sugerido** ao registrar = o menor entre o saldo da Conta PJ e o lucro do mês ainda não distribuído (nunca abaixo de zero). O pró-labore não conta nessa sugestão.
- **Já distribuído no mês** = pró-labore recebido + distribuições, isto é, tudo o que foi da Conta PJ para a conta corrente no mês (ADR-040).
- Distribuir não muda o plano: lucro, renda pessoal e orçamento continuam os previstos.

Exemplo: a Conta PJ começa zerada, recebe R$ 10.000,00, paga R$ 2.000,00 de custos e R$ 1.000,00 de pró-labore. Sobram R$ 7.000,00 nela. Depois de distribuir R$ 4.000,00, a Conta PJ fica com **R$ 3.000,00** e a conta corrente terá recebido **R$ 5.000,00**.

### 3.6 Cartões

Cartões de crédito.

**Em qual fatura cai uma compra.** Vale a **data da compra** (ADR-022, ADR-042):

- **antes** do dia de fechamento: entra na fatura que fecha naquele mês;
- **no dia do fechamento ou depois**: entra na fatura que fecha no mês seguinte;
- se o mês não tem o dia de fechamento (ex.: dia 31 em fevereiro), ele fecha no último dia.

**A fatura leva o nome do mês do vencimento:** se o dia do vencimento é maior que o do fechamento, vence no mesmo mês em que fecha; senão, no mês seguinte.

Exemplo: cartão que fecha dia 25 e vence dia 5.

- Compra em 24/12/2026 → fecha em 25/12 → fatura de **jan/2027** (vence 05/01).
- Compra em 25/12/2026 → fecha em 25/01 → fatura de **fev/2027** (vence 05/02).

Antes de salvar, o app mostra "Entra na fatura de … (vence …)" (ADR-042).

**Parcelas** (ADR-008, ADR-022):

- De 1 a 24, uma por fatura, a partir da fatura da data da compra.
- Os centavos que sobram da divisão vão para a **primeira** parcela.
- Exemplo (fecha dia 5, vence dia 12): R$ 100,00 em 3× em 06/12/2026 → jan/2027 **R$ 33,34**, fev/2027 R$ 33,33, mar/2027 R$ 33,33.
- Uma compra parcelada é editada ou excluída inteira.

**Qual fatura aparece em cada mês** (ADR-045). Início, Contas, *Mês → Cartões* e "A pagar" mostram a fatura que **vence no mês selecionado**, não a que está aberta hoje. Com o cartão do exemplo (fecha 25, vence 5), em dez/2026 aparece a fatura que vence em 05/12, fechada em 25/11. Sem nada lançado nela: R$ 0,00 e "Sem registro".

**Pagar a fatura é uma transferência, não um gasto** (ADR-008, ADR-022). O dinheiro sai da conta corrente e abate a fatura; as compras já contaram quando foram lançadas. Dá para pagar em partes, nunca mais do que falta. Um pagamento ainda não pode ser desfeito pelo app.

**Faturas já existentes** (ADR-023, ADR-024): o valor que o banco já mostrava de compras feitas antes do app, digitado no detalhe do cartão. Um por cartão e por mês; aparece como "Parcelas anteriores" e as compras novas somam a ele.

**Editar e excluir cartão** (ADR-024): mudar os dias de fechamento ou vencimento não move as compras já lançadas. "Excluir" apaga um cartão sem lançamentos; com lançamentos, o cartão é arquivado: some de Contas, de *Mês → Cartões* e do **+ Gasto**, e o histórico fica guardado.

### 3.7 Ajustes de conciliação

- **Conferir saldo** (conta corrente e Conta PJ): informe o saldo real do banco; o app lança a diferença como ajuste (ADR-009, ADR-031).
- **Informar fatura real** (cartões): o mesmo, para uma fatura (ADR-009).
- O saldo nunca é digitado por cima: ele só muda por lançamentos (ADR-007).
- No extrato, só os lançamentos feitos à mão (gastos do dia a dia e ajustes) podem ser editados ou excluídos. Os que vieram do plano mostram "Gerado pelo item <nome> do Mês" e são desfeitos por lá (ADR-021).

### 3.8 Dívidas (fora do cartão)

- Cadastro: nome, credor, valor original, mês de início e, se quiser, valor e número de parcelas (só informativos) (ADR-033).
- **Saldo devedor** = o saldo informado mais recente (um por mês, copiado do extrato do banco); sem nenhum, o valor original.
- **% pago** = (original − devedor) ÷ original, entre 0% e 100%.
- **Ritmo**: redução média por mês nos últimos 6 saldos informados, e a previsão de quitação. Precisa de pelo menos 2 saldos e de o saldo estar caindo.
- Para registrar pagamentos, escolha a **Dívida vinculada** ao criar a despesa fixa ou saída (não dá para vincular depois). Pagar o item lança a despesa na conta corrente e o pagamento aparece na dívida. O saldo devedor **não** muda sozinho.
- Dívida com saldo zero pode ser arquivada ("Quitadas").

### 3.9 Backup

- Em *Mais → Backup*: **Fazer backup no Google Drive** (pasta "PJ&PF – Backups") ou **Baixar no aparelho**. É um arquivo com todos os dados do lar, e os dois contam como o backup da semana (ADR-034).
- No computador (tela de 1024px ou mais), na primeira abertura de uma semana (segunda a domingo) sem backup, aparece "Backup semanal". "Agora não" vale até fechar a aba e deixa um aviso no Início. No celular não há lembrete.
- Se algo falhar (janela do Google bloqueada, sem internet, tempo esgotado), o app avisa e oferece baixar o arquivo.
- O app só enxerga no Drive os arquivos que ele mesmo criou.
- Também há um comando no computador, `npm run backup`. Restaurar é só por comando (`npm run restore`), num projeto **vazio**, com os mesmos usuários recriados com os mesmos e-mails.
- O arquivo tem dados reais: guarde em lugar privado.

### 3.10 Segurança: saída automática e ocultar valores

- Depois de **15 minutos** sem uso, o app sai da conta. O mesmo ao voltar para a aba após mais de 15 minutos fora. Não dá para desligar (ADR-028). Uma aba aberta só para ler a Ajuda não encerra a sessão (ADR-046).
- O ícone de **olho** troca todos os valores por "R$ •••••". A escolha vale só para o aparelho. Os campos em que você está digitando continuam visíveis (ADR-028).

---

## 4. Telas

No celular, o menu fica embaixo (Início, Mês, Contas, Relatórios, Mais), o olho no topo e o botão **+ Gasto** flutua no canto. No computador, tudo isso fica numa barra no topo, com o link **Ajuda** ao lado do olho (ADR-038, ADR-046).

### 4.1 Início

Resumo do mês escolhido. Abaixo do menu (ou na barra do topo): seletor de mês e a pílula **Saldo econômico**. O ⓘ dela abre "Por que seu saldo está assim" (ADR-044).

Blocos, nesta ordem (ADR-038):

1. **Conta corrente**: saldo; **Conferir saldo** (leva a Contas); **Projeção no fim do mês** (leva a *Mês → Plano*); gráfico do saldo no mês; barra do **Dia a dia** com gasto, envelope e dias restantes; logo abaixo, o **ritmo semanal** (ver 2.4): "Esta semana", com **Ver semanas**. Em um mês passado ou futuro, aparece só a lista das semanas.
2. **Para onde foi o dinheiro**: gastos por categoria em **Dia a dia** (padrão), **Cartões** (cada parcela no mês da fatura) ou **Tudo**. Mostra as 6 maiores e junta o resto em "Outras". Contas fixas, pagamentos de fatura, transferências, ajustes e faturas já existentes não entram (ADR-039).
3. **A pagar**: despesas fixas, outras saídas e faturas do mês ainda não pagas, por vencimento, com "Atrasado", "Vence hoje" ou "Vence em N dias". Itens sem vencimento ficam no fim, como "Sem data". **Ver no Mês** leva a Saídas.
4. **A receber**: **Para você** = pró-labore a receber + lucro ainda não distribuído. Lista as receitas do CNPJ e o pró-labore pendentes (a receita do CNPJ não entra no total "Para você"). O quadro **Conta PJ · disponível para distribuir** mostra quanto dá para tirar agora, com o botão **Distribuir** (em mês fechado, um link para Entradas).
5. **Cartões**: por cartão, a fatura que vence no mês, o status (Aberta, Fechada, Paga ou "Sem registro") e barras dessa fatura e das 5 seguintes. **Comprometido nos próximos 6 meses** soma o que falta pagar nessas 6 faturas, de todos os cartões. **Ver todas as faturas** leva a Contas (ADR-045).
6. **Planejamento**: uma barra por grupo (preenchimento = pago, traço = previsto, fim = destinado). Ao lado: "sobra" (no Dia a dia, destinado − gasto), "a transferir" (Poupança) ou "—"; "▲ faltam R$ X" quando o previsto passa do destinado e "▲ passou R$ X" quando o pago passa.
7. **Caixinhas**: saldo e meta de cada uma; abaixo, o **Não identificado no mês** (ADR-036).

Se faltar alguma conta, uma linha leva a Contas. Em meses anteriores ao primeiro mês com dados, a pílula e o Planejamento mostram "Sem dados neste mês" (ADR-045). No computador, o aviso "Backup da semana pendente" aparece acima de tudo (ADR-034).

### 4.2 Mês

Seletor de mês e quatro abas: **Entradas**, **Saídas**, **Cartões** e **Plano**. Cada aba tem a cor e o nome de onde o dinheiro se move: Entradas = Conta PJ; Saídas = conta corrente; Cartões = neutra, com cada cartão na sua cor; Plano = verde (ADR-041).

- **Entradas**
  - Resumo: saldos da **Conta PJ** e da **Conta corrente**; **Saldo final previsto**, **Renda pessoal** e **Já distribuído no mês**, cada um com ajuda (ⓘ).
  - **CNPJ**: Receitas, Custos (o pró-labore vem identificado) e **Distribuições de lucro**, com **Registrar distribuição**.
  - **Pessoa física**: Entradas pessoais.
  - Em cada lista: marcar como recebido ou pago, tocar no valor para editar, **Adicionar**.
- **Saídas**: totais **Previsto** e **Pago**; listas **Fixas** e **Outras saídas** (ADR-018, ADR-030).
- **Cartões**: total das faturas do mês e quanto falta pagar; por cartão, a fatura que vence no mês, **Informar fatura real**, **Pagar fatura** e **Ver compras** (ADR-045).
- **Plano**
  - **Projeção do fim do mês** (ADR-025, ver 2.3).
  - Os grupos, com destinado, previsto, pago e sobra; "Sem destino" com **Mandar para a Poupança**.
  - **Saldo econômico**.
  - **Ajustar este mês**: % e R$ lado a lado por grupo, total em centavos, **Completar**, **Cobrir faltas** e, se o mês tiver valores próprios, **Usar o planejamento padrão** (ADR-030, ADR-043).

**Fechar mês** (ao lado do seletor, ADR-032) mostra:

- **Falta pagar** (despesas fixas e outras saídas pendentes), com **Ver os itens**;
- **Poupança**: destinado, já transferido e falta transferir;
- **Sobra além do plano** (o saldo econômico, quando positivo);
- **Valor a mover para a caixinha**, sugerido como "falta transferir" + sobra, que você pode mudar;
- a **Caixinha** (sugere a primeira abaixo da meta; senão "Excedente"; senão a primeira).

**Transferir e fechar** faz o depósito e fecha; **Fechar sem transferir** só fecha. Se o valor for maior que o saldo da conta corrente, aparece um alerta, sem bloquear.

Um mês fechado mostra "Fechado" e **Reabrir mês**, e bloqueia alterações nas abas (ajuda e links funcionam). Reabrir não muda nenhum dado e mantém a transferência feita. O bloqueio é só da tela Mês: Contas e **+ Gasto** ainda aceitam lançamentos nesse mês (ADR-040).

**+ Gasto** (de qualquer tela, ADR-044):

- **Pago com**: **À vista** (débito ou Pix, com a data de hoje) ou um cartão.
- Valor e categoria (as mais usadas nos últimos 90 dias aparecem primeiro). Descrição é opcional; sem ela, vale o nome da categoria (ADR-020).
- Com cartão: data da compra (hoje, mas pode mudar), parcelas e a prévia da fatura (ADR-042).
- **Salvar e lançar outro** mantém a conta ou cartão, a data e a categoria; **Salvar e fechar** encerra.
- No celular há um teclado numérico; no computador, o valor é digitado num campo.

### 4.3 Contas

O seletor de mês escolhe quais faturas e extratos aparecem; os saldos são sempre os de agora. Cada conta tem sua cor, **Editar** e **Ver extrato (N)** (ADR-041).

Nesta ordem:

- **Conta corrente**: saldo, **Conferir saldo** e extrato. Lançamentos manuais podem ser editados ou excluídos (ADR-021).
- **Cartões**: a fatura que vence no mês (ADR-045) e **Ver faturas**. No detalhe: **Lançar compra** (abre o + Gasto com o cartão escolhido), a linha das faturas, os lançamentos, **Informar fatura real**, **Pagar fatura**, **Editar** e **Faturas já existentes** (ADR-022, ADR-024, ADR-044).
- **Caixinhas**: saldo, meta, **Resgatar** e **Ver movimentos**. No detalhe: **Depositar**, **Rendimento** e **Resgatar** (até o saldo, com motivo obrigatório, destacado no histórico).
- **Conta PJ**: saldo, **Conferir saldo** e extrato. Sem ela: **Cadastrar Conta PJ**, informando o saldo atual no banco (ADR-031).

### 4.4 Relatórios

**(em breve)** A tela ainda mostra "Em construção". Planejado: visão do ano, gastos por categoria, onde economizar e metas.

### 4.5 Mais

- **Dívidas**: em aberto e quitadas; em cada uma, saldo devedor, % pago, ritmo, evolução, saldos informados e pagamentos (ADR-033).
- **Categorias**: criar, renomear, arquivar e reativar (ADR-020). **(em breve)** marcar como essencial ou supérflua.
- **Planejamento padrão**: o padrão de cada grupo em % ou R$, com a conversão pela renda do mês escolhido; adicionar, renomear e arquivar grupos (ADR-030).
- **Backup**: data do último backup, Google Drive, baixar no aparelho e, quando conectado, **Desconectar Google Drive** (ADR-034).
- **Ajuda** (no celular): este guia (ADR-046).
- **Sair**.

---

## 5. Perguntas frequentes

**Por que meu saldo econômico está negativo?**
O que está previsto no mês passa da renda pessoal. Toque no ⓘ da pílula: o app mostra até três causas, da maior para a menor, como "▲ Cartões: planejado 12,6%, previsto 40,0% (+R$ X)". Ele também aponta a Poupança quando está abaixo da meta: "▲ Poupança: meta 35,2%, destinado 8,0% (−R$ X)". Se nenhuma causa aparecer, confira em *Mês → Plano* se o destinado soma mais que a renda (ADR-044).

**O saldo econômico é positivo, mas a projeção diz "Vai faltar". Por quê?**
O saldo econômico compara o plano com a renda. A projeção parte do dinheiro que há hoje na conta corrente: se ele está baixo, ou se há uma fatura grande vencendo, pode faltar mesmo com o plano equilibrado (ADR-025, ADR-027).

**Comprei hoje e a compra caiu na fatura de outro mês. Está certo?**
Compras feitas no dia do fechamento ou depois vão para a fatura seguinte, e a fatura leva o nome do mês em que vence. Confira os dias do cartão e a data da compra; o app mostra a fatura antes de salvar (ADR-042).

**Por que o pagamento da fatura não aparece como gasto?**
Porque cada compra já contou quando foi lançada. O pagamento só leva o dinheiro da conta corrente para o cartão (ADR-008, ADR-022).

**Por que não consigo registrar uma distribuição?**
Verifique: há uma Conta PJ e uma conta corrente cadastradas? O valor cabe no saldo da Conta PJ? Se as receitas ainda não foram marcadas como recebidas, o saldo dela pode estar menor do que você espera. E o mês não pode estar fechado (ADR-031, ADR-040).

**Por que o mês não me deixa editar nada?**
Ele está fechado. Toque em **Reabrir mês** (ADR-040).

**Por que aparece "Sem dados neste mês"?**
O mês é anterior ao primeiro mês com itens ou lançamentos do lar (ADR-045).

**Marquei uma conta como paga com o valor errado. Como corrijo?**
Desmarque, toque no valor para corrigir e marque de novo. O lançamento na conta é refeito com o valor certo (ADR-018).
