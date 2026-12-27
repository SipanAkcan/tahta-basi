# Tahta Başı

Chess.com maçlarını ücretsiz ve ayrıntılı analiz eden, istersen beş seviyeli bir bota karşı oynatan satranç uygulaması. Üyelik, şifre ya da sunucu tarafında hesap yok: motor doğrudan tarayıcında çalışır.

**Canlı:** <https://tahta-basi-production.up.railway.app>

![Analiz ekranı: Morphy'nin 1858 Paris Operası maçında vezir fedası "Dahiyane" olarak işaretlenmiş](docs/analiz.jpg)

## Neler yapar?

- **Maçlarını getirir.** Chess.com kullanıcı adını yaz, herkese açık maçların listelensin. Premium gerekmez.
- **Hamle hamle analiz eder.** Her hamleye Dahiyane'den Vahim hataya uzanan bir not verir, doğrusunu oklarla gösterir, iki tarafın doğruluk yüzdesini açılış, oyun ortası ve oyun sonu için ayrı ayrı hesaplar.
- **Maçı film gibi oynatır.** Önemli anlarda yavaşlar. İstediğin konumda taşı tutup kendi fikrini deneyebilirsin.
- **Bota karşı oynatır.** Beş seviye var; ilk dördü hamle doğruluğuna göre bilerek yanılır, beşincisi Stockfish 19'un tam gücüdür. Bitince oyunu tek tıkla analiz edersin.
- **Elle girişe izin verir.** Maçı tahtada yeniden oyna ya da PGN yapıştır.

## Çalıştırma

Node.js 22 veya üstü gerekir.

```bash
npm install
npm run build
npm start
```

Uygulama <http://localhost:3000> adresinde açılır. Geliştirirken `npm run dev`, testler için `npm test`, tip denetimi için `npm run check` kullan.

## Kendi kopyanı yayınlama

Depoyu kendi hesabına çatallayıp Railway'de bu depodan bir servis oluşturman yeterli. Derleme ve başlatma komutları `package.json` içinden okunur, ortam değişkeni gerekmez.

## Nasıl çalışır?

| Parça | Görevi |
| --- | --- |
| `src/lib/engine.ts` | Stockfish'i Web Worker içinde çalıştırır; analizde konumları birkaç motora paylaştırır |
| `src/lib/analysis.ts` | Motor sonuçlarından hamle notlarını, açıklamaları ve doğruluk yüzdesini çıkarır |
| `src/lib/levels.ts` | Botun seviyelerini kurar: aday hamleler arasından seviyenin yanılma payına uyanı seçer |
| `src/lib/chesscom.ts` | Chess.com'un herkese açık API'sini okur |
| `src/board.ts`, `src/fx.ts`, `src/sound.ts` | Tahta, efektler ve tarayıcıda üretilen sesler |
| `server.mjs` | Bağımlılıksız statik sunucu |

Çok çekirdekli motor `SharedArrayBuffer` kullandığı için sayfa `Cross-Origin-Opener-Policy` ve `Cross-Origin-Embedder-Policy` başlıklarıyla sunulmalıdır; `server.mjs` bunu yapar.

Beşinci seviyede bot önce 1,7 MB'lık hafif motorla başlar. Tam motor (99 MB) ilk kullanımda bir kez iner ve tarayıcıda saklanır.

Doğruluk yüzdesi Lichess'in yayımladığı formülle hesaplanır; Chess.com'un gösterdiği sayıyla birebir aynı olmaz.

Maçların, analizlerin ve ayarların yalnızca kendi tarayıcında durur.

## Lisans ve teşekkür

Proje [GPL-3.0-or-later](LICENSE) ile lisanslıdır. Kullandıkları:

- [Stockfish](https://stockfishchess.org) ve [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0)
- [chessground](https://github.com/lichess-org/chessground) (GPL-3.0-or-later)
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause)
- Taş çizimleri: Colin M.L. Burnett (GPL-2.0-or-later), renkleri değiştirildi
- Açılış adları: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0)
- Yazı tipleri: Onest ve Unbounded (OFL-1.1)

Chess.com ile bir bağlantısı yoktur.
