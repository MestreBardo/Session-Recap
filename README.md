# Session Recap

Protótipo de módulo para apresentações de recapitulação no Foundry VTT v14. Ainda não foi testado em uma instalação do Foundry.

## Uso

1. Copie este diretório para `Data/modules/session-recap` e reinicie o Foundry. Ative o módulo no mundo.
2. O mestre abre a aba **Scenes / Cenas** na barra lateral e clica em **Session Recap**. Na biblioteca, crie, abra ou exclua recaps. Cada recap tem seu próprio nome, quadros e música. O recap antigo é importado automaticamente na primeira abertura e permanece salvo como cópia de segurança. Dentro de cada recap, crie e ordene os quadros. Abra um quadro e clique com o botão direito sobre ele para adicionar texto, imagem, círculo, retângulo ou balão de fala. Ao selecionar um item, suas configurações aparecem na lateral; textos e balões permitem ajustar fonte, tamanho e cor; arraste-o para mudar sua posição. Selecione imagens ou formas e arraste a alça no canto inferior direito para redimensioná-las. Use os botões de voltar na lateral para retornar às configurações do quadro ou à lista.
3. Escolha uma cor de fundo e, se quiser, selecione uma imagem de fundo na biblioteca de arquivos do Foundry. Para um item de imagem, selecione o arquivo nas configurações do item. A grade pontilhada aparece apenas no editor. Informe caminhos de arquivos disponíveis para todos os jogadores (como `imagens/arquivo.webp` e `audio/musica.ogg`) ou URLs acessíveis. Escolha uma música geral na lista de quadros e, opcionalmente, uma música para cada quadro. As duas tocam juntas e têm volumes separados; cada participante pode ajustar seu próprio volume durante a apresentação.
4. Selecione cada item e defina **Quando aparece**: passo 0 fica visível desde o início; itens com o mesmo número aparecem juntos. Salve e apresente. O avanço revela o próximo passo que tiver itens e, depois do último, abre o quadro seguinte. O retrocesso percorre a sequência inversa.
5. Os botões de apresentação e os atalhos avançam ou retrocedem; os atalhos podem ser alterados nas configurações de controles do Foundry. O mestre encerra a apresentação pelo botão correspondente ou pressionando Esc.

Todos os jogadores conectados recebem a apresentação. Um jogador que entrar durante a apresentação recebe o último estado salvo. Navegadores podem exigir que cada jogador clique em **Ativar áudio** para permitir a reprodução. As mídias precisam estar acessíveis aos jogadores.

## Limitações atuais

A integração com Foundry v14 e a sincronização entre vários clientes precisam de testes reais. O manifesto da release permite instalar e atualizar o módulo pelo Foundry.
