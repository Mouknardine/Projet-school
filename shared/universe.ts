// L'univers du bot : les actions connues qu'il a le droit d'acheter.
//
// Trois bourses : États-Unis (sociétés américaines et grandes sociétés étrangères cotées à New York), Suisse et zone euro.
// Pas de fonds, pas de cryptomonnaies : le bot ne trade que des actions d'entreprises.
// Pour ajouter une action, il suffit d'une ligne « symbole Yahoo Finance|nom|secteur ».

export type UniverseMarket = 'US' | 'CH' | 'EU';

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
  market: UniverseMarket;
}

const SECTORS: Record<string, string> = {
  T: 'Tech',
  P: 'Puces',
  F: 'Finance',
  S: 'Santé',
  C: 'Consommation',
  L: 'Luxe',
  I: 'Industrie',
  E: 'Énergie',
  A: 'Auto',
  M: 'Médias et télécoms',
  X: 'Matériaux',
  U: 'Électricité et eau',
  V: 'Voyages et transport',
};

const US = `
AAPL|Apple|T
MSFT|Microsoft|T
GOOGL|Alphabet (Google)|T
AMZN|Amazon|C
META|Meta (Facebook)|M
NVDA|Nvidia|P
TSLA|Tesla|A
AVGO|Broadcom|P
AMD|AMD|P
INTC|Intel|P
QCOM|Qualcomm|P
MU|Micron|P
TXN|Texas Instruments|P
ADI|Analog Devices|P
AMAT|Applied Materials|P
LRCX|Lam Research|P
KLAC|KLA|P
MRVL|Marvell|P
ARM|Arm|P
TSM|TSMC|P
ON|ON Semiconductor|P
MCHP|Microchip|P
NXPI|NXP|P
SMCI|Super Micro Computer|P
ORCL|Oracle|T
CRM|Salesforce|T
ADBE|Adobe|T
NOW|ServiceNow|T
INTU|Intuit|T
IBM|IBM|T
CSCO|Cisco|T
ACN|Accenture|T
PLTR|Palantir|T
SNOW|Snowflake|T
PANW|Palo Alto Networks|T
CRWD|CrowdStrike|T
FTNT|Fortinet|T
ZS|Zscaler|T
NET|Cloudflare|T
DDOG|Datadog|T
MDB|MongoDB|T
TEAM|Atlassian|T
WDAY|Workday|T
ADSK|Autodesk|T
SNPS|Synopsys|P
CDNS|Cadence|P
ANET|Arista|T
DELL|Dell|T
HPQ|HP|T
HPE|Hewlett Packard Enterprise|T
WDC|Western Digital|T
STX|Seagate|T
SHOP|Shopify|T
UBER|Uber|V
ABNB|Airbnb|V
BKNG|Booking|V
DASH|DoorDash|C
LYFT|Lyft|V
EXPE|Expedia|V
RBLX|Roblox|M
U|Unity|T
TTWO|Take-Two (GTA)|M
SPOT|Spotify|M
NFLX|Netflix|M
DIS|Disney|M
CMCSA|Comcast|M
T|AT&T|M
VZ|Verizon|M
TMUS|T-Mobile US|M
SNAP|Snapchat|M
PINS|Pinterest|M
RDDT|Reddit|M
ZM|Zoom|T
TWLO|Twilio|T
DOCU|DocuSign|T
OKTA|Okta|T
APP|AppLovin|T
TTD|The Trade Desk|T
COIN|Coinbase|F
HOOD|Robinhood|F
SOFI|SoFi|F
XYZ|Block (Cash App)|F
PYPL|PayPal|F
AFRM|Affirm|F
V|Visa|F
MA|Mastercard|F
AXP|American Express|F
JPM|JPMorgan|F
BAC|Bank of America|F
WFC|Wells Fargo|F
C|Citigroup|F
GS|Goldman Sachs|F
MS|Morgan Stanley|F
SCHW|Charles Schwab|F
BLK|BlackRock|F
BX|Blackstone|F
KKR|KKR|F
COF|Capital One|F
USB|U.S. Bancorp|F
PNC|PNC|F
SPGI|S&P Global|F
MCO|Moody's|F
CME|CME Group|F
ICE|Intercontinental Exchange|F
CB|Chubb|F
PGR|Progressive|F
AIG|AIG|F
MET|MetLife|F
BRK-B|Berkshire Hathaway|F
UNH|UnitedHealth|S
JNJ|Johnson & Johnson|S
LLY|Eli Lilly|S
PFE|Pfizer|S
MRK|Merck & Co.|S
ABBV|AbbVie|S
BMY|Bristol Myers Squibb|S
AMGN|Amgen|S
GILD|Gilead|S
REGN|Regeneron|S
VRTX|Vertex|S
MRNA|Moderna|S
BIIB|Biogen|S
TMO|Thermo Fisher|S
DHR|Danaher|S
ABT|Abbott|S
MDT|Medtronic|S
ISRG|Intuitive Surgical|S
SYK|Stryker|S
BSX|Boston Scientific|S
CVS|CVS Health|S
CI|Cigna|S
ELV|Elevance Health|S
ZTS|Zoetis|S
DXCM|Dexcom|S
ILMN|Illumina|S
WMT|Walmart|C
COST|Costco|C
TGT|Target|C
HD|Home Depot|C
LOW|Lowe's|C
NKE|Nike|C
LULU|Lululemon|C
SBUX|Starbucks|C
MCD|McDonald's|C
CMG|Chipotle|C
YUM|Yum! (KFC, Pizza Hut)|C
DPZ|Domino's Pizza|C
KO|Coca-Cola|C
PEP|PepsiCo|C
MNST|Monster Beverage|C
PG|Procter & Gamble|C
CL|Colgate-Palmolive|C
KMB|Kimberly-Clark|C
EL|Estée Lauder|C
MDLZ|Mondelez|C
HSY|Hershey|C
GIS|General Mills|C
KHC|Kraft Heinz|C
PM|Philip Morris|C
MO|Altria|C
EBAY|eBay|C
ETSY|Etsy|C
BBY|Best Buy|C
ROST|Ross Stores|C
TJX|TJX (TK Maxx)|C
DLTR|Dollar Tree|C
DG|Dollar General|C
CHWY|Chewy|C
CROX|Crocs|C
DECK|Deckers (Hoka, UGG)|C
RL|Ralph Lauren|L
TPR|Tapestry (Coach)|L
MAT|Mattel|C
HAS|Hasbro|C
GME|GameStop|C
PTON|Peloton|C
F|Ford|A
GM|General Motors|A
RIVN|Rivian|A
LCID|Lucid|A
CVNA|Carvana|A
BA|Boeing|I
LMT|Lockheed Martin|I
RTX|RTX (Raytheon)|I
NOC|Northrop Grumman|I
GD|General Dynamics|I
GE|GE Aerospace|I
GEV|GE Vernova|I
HON|Honeywell|I
CAT|Caterpillar|I
DE|John Deere|I
MMM|3M|I
EMR|Emerson|I
ETN|Eaton|I
VRT|Vertiv|I
PH|Parker Hannifin|I
ITW|Illinois Tool Works|I
UPS|UPS|V
FDX|FedEx|V
UNP|Union Pacific|V
CSX|CSX|V
DAL|Delta Air Lines|V
UAL|United Airlines|V
AAL|American Airlines|V
LUV|Southwest Airlines|V
MAR|Marriott|V
HLT|Hilton|V
RCL|Royal Caribbean|V
CCL|Carnival|V
LVS|Las Vegas Sands|V
MGM|MGM Resorts|V
DKNG|DraftKings|M
RKLB|Rocket Lab|I
JOBY|Joby Aviation|I
IONQ|IonQ|T
XOM|ExxonMobil|E
CVX|Chevron|E
COP|ConocoPhillips|E
OXY|Occidental|E
SLB|SLB|E
HAL|Halliburton|E
EOG|EOG Resources|E
MPC|Marathon Petroleum|E
PSX|Phillips 66|E
VLO|Valero|E
KMI|Kinder Morgan|E
FSLR|First Solar|E
ENPH|Enphase|E
NEE|NextEra Energy|U
DUK|Duke Energy|U
SO|Southern Company|U
CEG|Constellation Energy|U
VST|Vistra|U
FCX|Freeport-McMoRan|X
NEM|Newmont|X
LIN|Linde|X
SHW|Sherwin-Williams|X
DOW|Dow|X
NUE|Nucor|X
AA|Alcoa|X
ALB|Albemarle|X
MSTR|Strategy (MicroStrategy)|T
BABA|Alibaba|C
PDD|PDD (Temu)|C
JD|JD.com|C
BIDU|Baidu|T
NIO|NIO|A
LI|Li Auto|A
XPEV|XPeng|A
SONY|Sony|M
TM|Toyota|A
HMC|Honda|A
SE|Sea (Shopee)|C
MELI|MercadoLibre|C
NU|Nubank|F
AZN|AstraZeneca|S
GSK|GSK|S
NVO|Novo Nordisk|S
SHEL|Shell|E
BP|BP|E
HSBC|HSBC|F
UL|Unilever|C
DEO|Diageo|C
BTI|British American Tobacco|C
RIO|Rio Tinto|X
BHP|BHP|X
VALE|Vale|X
BIRK|Birkenstock|C
ONON|On|C
`;

const CH = `
NESN.SW|Nestlé|C
NOVN.SW|Novartis|S
ROP.SW|Roche|S
UBSG.SW|UBS|F
ZURN.SW|Zurich Insurance|F
ABBN.SW|ABB|I
CFR.SW|Richemont|L
SREN.SW|Swiss Re|F
HOLN.SW|Holcim|X
LONN.SW|Lonza|S
SIKA.SW|Sika|X
GIVN.SW|Givaudan|C
ALC.SW|Alcon|S
SLHN.SW|Swiss Life|F
PGHN.SW|Partners Group|F
SCMN.SW|Swisscom|M
GEBN.SW|Geberit|I
KNIN.SW|Kuehne + Nagel|V
LOGN.SW|Logitech|T
AMRZ.SW|Amrize|X
UHR.SW|Swatch Group|L
SOON.SW|Sonova|S
STMN.SW|Straumann|S
SGSN.SW|SGS|I
SCHP.SW|Schindler|I
LISP.SW|Lindt & Sprüngli|C
BAER.SW|Julius Baer|F
VACN.SW|VAT Group|P
TEMN.SW|Temenos|T
AVOL.SW|Avolta|V
SDZ.SW|Sandoz|S
GALD.SW|Galderma|S
BARN.SW|Barry Callebaut|C
EMSN.SW|Ems-Chemie|X
HBAN.SW|Helvetia Baloise|F
BCVN.SW|BCV|F
CLN.SW|Clariant|X
GF.SW|Georg Fischer|I
AMS.SW|ams Osram|P
COTN.SW|Comet|P
FHZN.SW|Aéroport de Zurich|V
YPSN.SW|Ypsomed|S
ACLN.SW|Accelleron|I
BKW.SW|BKW|U
DKSH.SW|DKSH|C
SFZN.SW|Siegfried|S
SQN.SW|Swissquote|F
SRAIL.SW|Stadler Rail|I
VZN.SW|VZ Holding|F
`;

const EU = `
ASML.AS|ASML|P
ASM.AS|ASM International|P
BESI.AS|BE Semiconductor|P
ADYEN.AS|Adyen|F
INGA.AS|ING|F
HEIA.AS|Heineken|C
PHIA.AS|Philips|S
AD.AS|Ahold Delhaize|C
PRX.AS|Prosus|T
UMG.AS|Universal Music|M
KPN.AS|KPN|M
MC.PA|LVMH|L
RMS.PA|Hermès|L
KER.PA|Kering (Gucci)|L
OR.PA|L'Oréal|C
AI.PA|Air Liquide|X
AIR.PA|Airbus|I
SAF.PA|Safran|I
HO.PA|Thales|I
AM.PA|Dassault Aviation|I
SU.PA|Schneider Electric|I
TTE.PA|TotalEnergies|E
SAN.PA|Sanofi|S
EL.PA|EssilorLuxottica|S
BNP.PA|BNP Paribas|F
ACA.PA|Crédit Agricole|F
GLE.PA|Société Générale|F
CS.PA|AXA|F
DG.PA|Vinci|I
SGO.PA|Saint-Gobain|X
BN.PA|Danone|C
RI.PA|Pernod Ricard|C
CA.PA|Carrefour|C
ORA.PA|Orange|M
VIE.PA|Veolia|U
ENGI.PA|Engie|U
CAP.PA|Capgemini|T
DSY.PA|Dassault Systèmes|T
STMPA.PA|STMicroelectronics|P
STLAP.PA|Stellantis|A
RNO.PA|Renault|A
ML.PA|Michelin|A
PUB.PA|Publicis|M
UBI.PA|Ubisoft|M
AF.PA|Air France-KLM|V
AC.PA|Accor|V
SAP.DE|SAP|T
SIE.DE|Siemens|I
ENR.DE|Siemens Energy|I
ALV.DE|Allianz|F
MUV2.DE|Munich Re|F
DTE.DE|Deutsche Telekom|M
AIXA.DE|Aixtron|P
IFX.DE|Infineon|P
BAS.DE|BASF|X
BAYN.DE|Bayer|S
MRK.DE|Merck KGaA|S
BMW.DE|BMW|A
MBG.DE|Mercedes-Benz|A
VOW3.DE|Volkswagen|A
P911.DE|Porsche|A
CON.DE|Continental|A
ADS.DE|Adidas|C
PUM.DE|Puma|C
ZAL.DE|Zalando|C
DHL.DE|DHL|V
LHA.DE|Lufthansa|V
DBK.DE|Deutsche Bank|F
CBK.DE|Commerzbank|F
DB1.DE|Deutsche Börse|F
RHM.DE|Rheinmetall|I
MTX.DE|MTU Aero Engines|I
HAG.DE|Hensoldt|I
EOAN.DE|E.ON|U
RWE.DE|RWE|U
BEI.DE|Beiersdorf (Nivea)|C
HEN3.DE|Henkel|C
HFG.DE|HelloFresh|C
DHER.DE|Delivery Hero|C
HEI.DE|Heidelberg Materials|X
FRE.DE|Fresenius|S
RACE.MI|Ferrari|A
ENI.MI|Eni|E
ENEL.MI|Enel|U
UCG.MI|UniCredit|F
ISP.MI|Intesa Sanpaolo|F
G.MI|Generali|F
LDO.MI|Leonardo|I
MONC.MI|Moncler|L
PRY.MI|Prysmian|I
CPR.MI|Campari|C
ITX.MC|Inditex (Zara)|C
SAN.MC|Santander|F
BBVA.MC|BBVA|F
IBE.MC|Iberdrola|U
TEF.MC|Telefónica|M
REP.MC|Repsol|E
AENA.MC|Aena|V
CABK.MC|CaixaBank|F
ABI.BR|AB InBev|C
KBC.BR|KBC|F
UCB.BR|UCB|S
ARGX.BR|argenx|S
NOKIA.HE|Nokia|T
NDA-FI.HE|Nordea|F
`;

function parse(text: string, market: UniverseMarket): Stock[] {
  return text
    .trim()
    .split('\n')
    .map((line) => {
      const [symbol, name, sector] = line.split('|');
      return { symbol, name, sector: SECTORS[sector], market };
    });
}

export const UNIVERSE: Stock[] = [...parse(US, 'US'), ...parse(CH, 'CH'), ...parse(EU, 'EU')];

const BY_SYMBOL = new Map(UNIVERSE.map((s) => [s.symbol, s]));

export const stockOf = (symbol: string): Stock | undefined => BY_SYMBOL.get(symbol);

export const MARKET_LABELS: Record<UniverseMarket, string> = { US: 'États-Unis', CH: 'Suisse', EU: 'Europe' };
