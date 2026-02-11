# Jarðhitahol í Føroyum

Static web app (HTML, CSS, JavaScript) sum vísir jarðhitahol í Føroyum við lokalari dátufílu.

## Innihald

- Interaktivt kort við punktum fyri hol
- Smálutir-tabella við sortering og kolonnu-filtrering
- Dýpdar-grafur (upp til 700m + `>700m`)
- Hagtøl, sum fylgja valdum filtrum

## Koyring

### Mælt (lokalur static server)

```bash
npx serve .
```

Lat URL'ina upp, sum kemur í terminalinum (oftast `http://localhost:3000`).

### Einfalt (uttan server)

Tú kanst eisini opna `index.html` beinleiðis, men lokalur server er meira stabilur.

## Fílu-yvirlit

- `index.html` - høvuðs UI
- `styles.css` - styling
- `app.js` - logikkur (kort, filter, sortering, grafur)
- `data/drill_data.json` - lokal datakelda

## Data

Appin lesur frá `data/drill_data.json`.  
Um tú dagførir dátuna, er nóg mikið at skifta hesa fíluna út.