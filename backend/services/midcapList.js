// Top 200 NSE Midcap & Next-Tier constituents: Nifty Midcap 150 + Nifty Smallcap 50 (verified against Angel One ScripMaster)
const MIDCAP_SYMBOLS = [
  "360ONE-EQ", // 360 ONE WAM Ltd.,Financial Services
  "AIAENG-EQ", // AIA Engineering Ltd.,Capital Goods
  "APLAPOLLO-EQ", // APL Apollo Tubes Ltd.,Capital Goods
  "AUBANK-EQ", // AU Small Finance Bank Ltd.,Financial Services
  "ABBOTINDIA-EQ", // Abbott India Ltd.,Healthcare
  "ATGL-EQ", // Adani Total Gas Ltd.,Oil Gas & Consumable Fuels
  "ABCAPITAL-EQ", // Aditya Birla Capital Ltd.,Financial Services
  "AJANTPHARM-EQ", // Ajanta Pharmaceuticals Ltd.,Healthcare
  "ALKEM-EQ", // Alkem Laboratories Ltd.,Healthcare
  "ANTHEM-EQ", // Anthem Biosciences Ltd.,Healthcare
  "APARINDS-EQ", // Apar Industries Ltd.,Capital Goods
  "ASHOKLEY-EQ", // Ashok Leyland Ltd.,Capital Goods
  "ASTERDM-EQ", // Aster DM Quality Care Ltd.,Healthcare
  "ASTRAL-EQ", // Astral Ltd.,Capital Goods
  "AUROPHARMA-EQ", // Aurobindo Pharma Ltd.,Healthcare
  "AIIL-EQ", // Authum Investment & Infrastructure Ltd.,Financial Services
  "BAJAJHFL-EQ", // Bajaj Housing Finance Ltd.,Financial Services
  "BALKRISIND-EQ", // Balkrishna Industries Ltd.,Automobile and Auto Components
  "BANKINDIA-EQ", // Bank of India,Financial Services
  "MAHABANK-EQ", // Bank of Maharashtra,Financial Services
  "BERGEPAINT-EQ", // Berger Paints India Ltd.,Consumer Durables
  "BDL-EQ", // Bharat Dynamics Ltd.,Capital Goods
  "BHARATFORG-EQ", // Bharat Forge Ltd.,Automobile and Auto Components
  "BHEL-EQ", // Bharat Heavy Electricals Ltd.,Capital Goods
  "BHARTIHEXA-EQ", // Bharti Hexacom Ltd.,Telecommunication
  "GROWW-EQ", // Billionbrains Garage Ventures Ltd.,Financial Services
  "BIOCON-EQ", // Biocon Ltd.,Healthcare
  "BLUESTARCO-EQ", // Blue Star Ltd.,Consumer Durables
  "CRISIL-EQ", // CRISIL Ltd.,Financial Services
  "COCHINSHIP-EQ", // Cochin Shipyard Ltd.,Capital Goods
  "COFORGE-EQ", // Coforge Ltd.,Information Technology
  "COLPAL-EQ", // Colgate Palmolive (India) Ltd.,Fast Moving Consumer Goods
  "CONCOR-EQ", // Container Corporation of India Ltd.,Services
  "COROMANDEL-EQ", // Coromandel International Ltd.,Chemicals
  "DABUR-EQ", // Dabur India Ltd.,Fast Moving Consumer Goods
  "DALBHARAT-EQ", // Dalmia Bharat Ltd.,Construction Materials
  "DIXON-EQ", // Dixon Technologies (India) Ltd.,Consumer Durables
  "EMBASSY-RR", // EMBASSY OFFICE PARKS REIT,Realty
  "ENDURANCE-EQ", // Endurance Technologies Ltd.,Automobile and Auto Components
  "ESCORTS-EQ", // Escorts Kubota Ltd.,Capital Goods
  "EXIDEIND-EQ", // Exide Industries Ltd.,Automobile and Auto Components
  "NYKAA-EQ", // FSN E-Commerce Ventures Ltd.,Consumer Services
  "FEDERALBNK-EQ", // Federal Bank Ltd.,Financial Services
  "FACT-EQ", // Fertilisers and Chemicals Travancore Ltd.,Chemicals
  "FORTIS-EQ", // Fortis Healthcare Ltd.,Healthcare
  "GVT&D-EQ", // GE Vernova T&D India Ltd.,Capital Goods
  "GMRAIRPORT-EQ", // GMR Airports Ltd.,Services
  "GICRE-EQ", // General Insurance Corporation of India,Financial Services
  "GLAXO-EQ", // Glaxosmithkline Pharmaceuticals Ltd.,Healthcare
  "GLENMARK-EQ", // Glenmark Pharmaceuticals Ltd.,Healthcare
  "MEDANTA-EQ", // Global Health Ltd.,Healthcare
  "GODFRYPHLP-EQ", // Godfrey Phillips India Ltd.,Fast Moving Consumer Goods
  "GODREJIND-EQ", // Godrej Industries Ltd.,Diversified
  "GODREJPROP-EQ", // Godrej Properties Ltd.,Realty
  "FLUOROCHEM-EQ", // Gujarat Fluorochemicals Ltd.,Chemicals
  "HDBFS-EQ", // HDB Financial Services Ltd.,Financial Services
  "HAVELLS-EQ", // Havells India Ltd.,Consumer Durables
  "HEROMOTOCO-EQ", // Hero MotoCorp Ltd.,Automobile and Auto Components
  "HEXT-EQ", // Hexaware Technologies Ltd.,Information Technology
  "HINDCOPPER-EQ", // Hindustan Copper Ltd.,Metals & Mining
  "HINDPETRO-EQ", // Hindustan Petroleum Corporation Ltd.,Oil Gas & Consumable Fuels
  "HUDCO-EQ", // Housing & Urban Development Corporation Ltd.,Financial Services
  "ICICILIFE-EQ", // ICICI Life Insurance Ltd.,Financial Services
  "ICICIGI-EQ", // ICICI Lombard General Insurance Company Ltd.,Financial Services
  "ICICIAMC-EQ", // ICICI Prudential Asset Management Company Ltd.,Financial Services
  "IDFCFIRSTB-EQ", // IDFC First Bank Ltd.,Financial Services
  "ITCHOTELS-EQ", // ITC Hotels Ltd.,Consumer Services
  "INDIANB-EQ", // Indian Bank,Financial Services
  "INDHOTEL-EQ", // Indian Hotels Co. Ltd.,Consumer Services
  "IOB-EQ", // Indian Overseas Bank,Financial Services
  "IRCTC-EQ", // Indian Railway Catering And Tourism Corporation Ltd.,Consumer Services
  "IREDA-EQ", // Indian Renewable Energy Development Agency Ltd.,Financial Services
  "INDUSTOWER-EQ", // Indus Towers Ltd.,Telecommunication
  "INDUSINDBK-EQ", // IndusInd Bank Ltd.,Financial Services
  "NAUKRI-EQ", // Info Edge (India) Ltd.,Consumer Services
  "IPCALAB-EQ", // Ipca Laboratories Ltd.,Healthcare
  "JKCEMENT-EQ", // J.K. Cement Ltd.,Construction Materials
  "JSWENERGY-EQ", // JSW Energy Ltd.,Power
  "JSWINFRA-EQ", // JSW Infrastructure Ltd.,Services
  "JSL-EQ", // Jindal Stainless Ltd.,Metals & Mining
  "JUBLFOOD-EQ", // Jubilant Foodworks Ltd.,Consumer Services
  "KPRMILL-EQ", // K.P.R. Mill Ltd.,Textiles
  "KEI-EQ", // KEI Industries Ltd.,Capital Goods
  "KALYANKJIL-EQ", // Kalyan Jewellers India Ltd.,Consumer Durables
  "LTF-EQ", // L&T Finance Ltd.,Financial Services
  "LTTS-EQ", // L&T Technology Services Ltd.,Information Technology
  "LGEINDIA-EQ", // LG Electronics India Ltd.,Consumer Durables
  "LICHSGFIN-EQ", // LIC Housing Finance Ltd.,Financial Services
  "LAURUSLABS-EQ", // Laurus Labs Ltd.,Healthcare
  "LENSKART-EQ", // Lenskart Solutions Ltd.,Consumer Services
  "LICI-EQ", // Life Insurance Corporation of India,Financial Services
  "LINDEINDIA-EQ", // Linde India Ltd.,Chemicals
  "LLOYDSME-EQ", // Lloyds Metals And Energy Ltd.,Metals & Mining
  "LODHA-EQ", // Lodha Developers Ltd.,Realty
  "LUPIN-EQ", // Lupin Ltd.,Healthcare
  "MRF-EQ", // MRF Ltd.,Automobile and Auto Components
  "M&MFIN-EQ", // Mahindra & Mahindra Financial Services Ltd.,Financial Services
  "MANKIND-EQ", // Mankind Pharma Ltd.,Healthcare
  "MARICO-EQ", // Marico Ltd.,Fast Moving Consumer Goods
  "MFSL-EQ", // Max Financial Services Ltd.,Financial Services
  "MEESHO-EQ", // Meesho Ltd.,Consumer Services
  "MOTILALOFS-EQ", // Motilal Oswal Financial Services Ltd.,Financial Services
  "MPHASIS-EQ", // MphasiS Ltd.,Information Technology
  "MCX-EQ", // Multi Commodity Exchange of India Ltd.,Financial Services
  "NHPC-EQ", // NHPC Ltd.,Power
  "NLCINDIA-EQ", // NLC India Ltd.,Power
  "NMDC-EQ", // NMDC Ltd.,Metals & Mining
  "NTPCGREEN-EQ", // NTPC Green Energy Ltd.,Power
  "NH-EQ", // Narayana Hrudayalaya Ltd.,Healthcare
  "NATIONALUM-EQ", // National Aluminium Co. Ltd.,Metals & Mining
  "NAM-INDIA-EQ", // Nippon Life India Asset Management Ltd.,Financial Services
  "OBEROIRLTY-EQ", // Oberoi Realty Ltd.,Realty
  "OIL-EQ", // Oil India Ltd.,Oil Gas & Consumable Fuels
  "PAYTM-EQ", // One 97 Communications Ltd.,Financial Services
  "OFSS-EQ", // Oracle Financial Services Software Ltd.,Information Technology
  "POLICYBZR-EQ", // PB Fintech Ltd.,Financial Services
  "PIIND-EQ", // PI Industries Ltd.,Chemicals
  "PAGEIND-EQ", // Page Industries Ltd.,Textiles
  "PATANJALI-EQ", // Patanjali Foods Ltd.,Fast Moving Consumer Goods
  "PERSISTENT-EQ", // Persistent Systems Ltd.,Information Technology
  "PETRONET-EQ", // Petronet LNG Ltd.,Oil Gas & Consumable Fuels
  "PHOENIXLTD-EQ", // Phoenix Mills Ltd.,Realty
  "PIRAMALFIN-EQ", // Piramal Finance Ltd.,Financial Services
  "PREMIERENE-EQ", // Premier Energies Ltd.,Capital Goods
  "PRESTIGE-EQ", // Prestige Estates Projects Ltd.,Realty
  "RECLTD-EQ", // REC Ltd.,Financial Services
  "RADICO-EQ", // Radico Khaitan Ltd,Fast Moving Consumer Goods
  "RVNL-EQ", // Rail Vikas Nigam Ltd.,Construction
  "SBICARD-EQ", // SBI Cards and Payment Services Ltd.,Financial Services
  "SRF-EQ", // SRF Ltd.,Chemicals
  "SCHAEFFLER-EQ", // Schaeffler India Ltd.,Automobile and Auto Components
  "SHREECEM-EQ", // Shree Cement Ltd.,Construction Materials
  "SAIL-EQ", // Steel Authority of India Ltd.,Metals & Mining
  "SUNDARMFIN-EQ", // Sundaram Finance Ltd.,Financial Services
  "SUPREMEIND-EQ", // Supreme Industries Ltd.,Capital Goods
  "SUZLON-EQ", // Suzlon Energy Ltd.,Capital Goods
  "SWIGGY-EQ", // Swiggy Ltd.,Consumer Services
  "TATACOMM-EQ", // Tata Communications Ltd.,Telecommunication
  "TATAINVEST-EQ", // Tata Investment Corporation Ltd.,Financial Services
  "THERMAX-EQ", // Thermax Ltd.,Capital Goods
  "TORNTPOWER-EQ", // Torrent Power Ltd.,Power
  "TIINDIA-EQ", // Tube Investments of India Ltd.,Automobile and Auto Components
  "UNOMINDA-EQ", // UNO Minda Ltd.,Automobile and Auto Components
  "UPL-EQ", // UPL Ltd.,Chemicals
  "UBL-EQ", // United Breweries Ltd.,Fast Moving Consumer Goods
  "UNITDSPR-EQ", // United Spirits Ltd.,Fast Moving Consumer Goods
  "VMM-EQ", // Vishal Mega Mart Ltd.,Consumer Services
  "VOLTAS-EQ", // Voltas Ltd.,Consumer Durables
  "WAAREEENER-EQ", // Waaree Energies Ltd.,Capital Goods
  "YESBANK-EQ", // Yes Bank Ltd.,Financial Services
  "ACUTAAS-EQ", // Acutaas Chemicals Ltd.,Healthcare
  "AEGISLOG-EQ", // Aegis Logistics Ltd.,Oil Gas & Consumable Fuels
  "AFFLE-EQ", // Affle 3i Ltd.,Information Technology
  "ARE&M-EQ", // Amara Raja Energy & Mobility Ltd.,Automobile and Auto Components
  "AMBER-EQ", // Amber Enterprises India Ltd.,Consumer Durables
  "ANANDRATHI-EQ", // Anand Rathi Wealth Ltd.,Financial Services
  "ANGELONE-EQ", // Angel One Ltd.,Financial Services
  "APOLLOTYRE-EQ", // Apollo Tyres Ltd.,Automobile and Auto Components
  "ATHERENERG-EQ", // Ather Energy Ltd.,Automobile and Auto Components
  "BANDHANBNK-EQ", // Bandhan Bank Ltd.,Financial Services
  "CDSL-EQ", // Central Depository Services (India) Ltd.,Financial Services
  "CUB-EQ", // City Union Bank Ltd.,Financial Services
  "CAMS-EQ", // Computer Age Management Services Ltd.,Financial Services
  "CROMPTON-EQ", // Crompton Greaves Consumer Electricals Ltd.,Consumer Durables
  "DELHIVERY-EQ", // Delhivery Ltd.,Services
  "LALPATHLAB-EQ", // Dr. Lal Path Labs Ltd.,Healthcare
  "GLAND-EQ", // Gland Pharma Ltd.,Healthcare
  "GESHIP-EQ", // Great Eastern Shipping Co. Ltd.,Services
  "HFCL-BE", // HFCL Ltd.,Telecommunication
  "HSCL-EQ", // Himadri Speciality Chemical Ltd.,Chemicals
  "IIFL-EQ", // IIFL Finance Ltd.,Financial Services
  "IGL-EQ", // Indraprastha Gas Ltd.,Oil Gas & Consumable Fuels
  "INOXWIND-EQ", // Inox Wind Ltd.,Capital Goods
  "KPITTECH-EQ", // KPIT Technologies Ltd.,Information Technology
  "KARURVYSYA-EQ", // Karur Vysya Bank Ltd.,Financial Services
  "KAYNES-EQ", // Kaynes Technology India Ltd.,Capital Goods
  "KFINTECH-EQ", // Kfin Technologies Ltd.,Financial Services
  "KIRLOSENG-EQ", // Kirloskar Oil Eng Ltd.,Capital Goods
  "MTARTECH-EQ", // MTAR Technologies Ltd.,Capital Goods
  "MANAPPURAM-EQ", // Manappuram Finance Ltd.,Financial Services
  "NATCOPHARM-EQ", // NATCO Pharma Ltd.,Healthcare
  "NBCC-EQ", // NBCC (India) Ltd.,Construction
  "NAVINFLUOR-EQ", // Navin Fluorine International Ltd.,Chemicals
  "NEULANDLAB-EQ", // Neuland Laboratories Ltd.,Healthcare
  "ONESOURCE-EQ", // Onesource Specialty Pharma Ltd.,Healthcare
  "PGEL-EQ", // PG Electroplast Ltd.,Consumer Durables
  "PNBHOUSING-EQ", // PNB Housing Finance Ltd.,Financial Services
  "PPLPHARMA-EQ", // Piramal Pharma Ltd.,Healthcare
  "POONAWALLA-EQ", // Poonawalla Fincorp Ltd.,Financial Services
  "RBLBANK-EQ", // RBL Bank Ltd.,Financial Services
  "REDINGTON-EQ", // Redington Ltd.,Services
  "SAILIFE-EQ", // Sai Life Sciences Ltd.,Healthcare
  "SONACOMS-EQ", // Sona BLW Precision Forgings Ltd.,Automobile and Auto Components
  "SYNGENE-EQ", // Syngene International Ltd.,Healthcare
  "TDPOWERSYS-EQ", // TD Power Systems Ltd.,Capital Goods
  "TATACHEM-EQ", // Tata Chemicals Ltd.,Chemicals
  "TATAELXSI-EQ", // Tata Elxsi Ltd.,Information Technology
  "TATATECH-EQ", // Tata Technologies Ltd.,Information Technology
  "WELCORP-EQ", // Welspun Corp Ltd.,Capital Goods
  "WOCKPHARMA-EQ", // Wockhardt Ltd.,Healthcare
];

module.exports = MIDCAP_SYMBOLS;
