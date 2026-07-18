//+------------------------------------------------------------------+
//|                                              DZ_JsonReporter.mq5 |
//|  Exporte le compte + l'historique des trades + les positions     |
//|  ouvertes vers un fichier JSON lisible par DZ Portfolio Manager. |
//|                                                                  |
//|  Fichier écrit dans :                                            |
//|    MQL5\Files\<FileName>            (ou dossier commun si        |
//|    UseCommonFolder = true :                                      |
//|    C:\Users\<user>\AppData\Roaming\MetaQuotes\Terminal\Common\Files) |
//|                                                                  |
//|  À attacher sur UN SEUL graphique (n'importe lequel).            |
//+------------------------------------------------------------------+
#property copyright "DZ Portfolio Manager"
#property version   "1.10"
#property strict

input string FileName            = "darwinex_report.json"; // Nom du fichier JSON
input int    ExportIntervalSec   = 60;                     // Intervalle d'export (secondes)
input bool   UseCommonFolder     = true;                   // Écrire dans le dossier commun
input datetime HistoryFromDate   = D'2026.01.01 00:00';    // Début de l'historique exporté

//+------------------------------------------------------------------+
int OnInit()
  {
   EventSetTimer(MathMax(ExportIntervalSec, 10));
   ExportJson();   // premier export immédiat
   Print("DZ_JsonReporter démarré → ", FileName,
         UseCommonFolder ? " (dossier commun)" : " (MQL5\\Files)");
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason) { EventKillTimer(); }
void OnTimer() { ExportJson(); }

//+------------------------------------------------------------------+
//| Échappe une chaîne pour JSON                                     |
//+------------------------------------------------------------------+
string JsonEsc(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\n", " ");
   StringReplace(s, "\r", " ");
   return(s);
  }

string JsonTime(datetime t)
  {
   return(TimeToString(t, TIME_DATE|TIME_SECONDS)); // "yyyy.mm.dd hh:mi:ss"
  }

//+------------------------------------------------------------------+
//| Construit et écrit le fichier JSON                               |
//+------------------------------------------------------------------+
void ExportJson()
  {
   string json = "{\n";

   //--- compte -----------------------------------------------------
   json += "\"account\":{";
   json += "\"number\":"   + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ",";
   json += "\"name\":\""   + JsonEsc(AccountInfoString(ACCOUNT_NAME)) + "\",";
   json += "\"broker\":\"" + JsonEsc(AccountInfoString(ACCOUNT_COMPANY)) + "\",";
   json += "\"currency\":\"" + AccountInfoString(ACCOUNT_CURRENCY) + "\",";
   json += "\"balance\":"  + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) + ",";
   json += "\"equity\":"   + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2) + ",";
   json += "\"margin\":"   + DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN), 2) + ",";
   json += "\"profit\":"   + DoubleToString(AccountInfoDouble(ACCOUNT_PROFIT), 2);
   json += "},\n";

   json += "\"updated\":\"" + JsonTime(TimeCurrent()) + "\",\n";

   //--- positions ouvertes ----------------------------------------
   json += "\"open_trades\":[";
   int total = PositionsTotal();
   bool first = true;
   for(int i = 0; i < total; i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!first) json += ",";
      first = false;
      json += "\n{";
      json += "\"ticket\":"     + IntegerToString((long)ticket) + ",";
      json += "\"symbol\":\""   + JsonEsc(PositionGetString(POSITION_SYMBOL)) + "\",";
      json += "\"type\":\""     + (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_SELL ? "sell" : "buy") + "\",";
      json += "\"lots\":"       + DoubleToString(PositionGetDouble(POSITION_VOLUME), 2) + ",";
      json += "\"open_time\":\"" + JsonTime((datetime)PositionGetInteger(POSITION_TIME)) + "\",";
      json += "\"open_price\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), 5) + ",";
      json += "\"sl\":"         + DoubleToString(PositionGetDouble(POSITION_SL), 5) + ",";
      json += "\"tp\":"         + DoubleToString(PositionGetDouble(POSITION_TP), 5) + ",";
      json += "\"swap\":"       + DoubleToString(PositionGetDouble(POSITION_SWAP), 2) + ",";
      json += "\"profit\":"     + DoubleToString(PositionGetDouble(POSITION_PROFIT), 2) + ",";
      json += "\"magic\":"      + IntegerToString(PositionGetInteger(POSITION_MAGIC)) + ",";
      json += "\"comment\":\""  + JsonEsc(PositionGetString(POSITION_COMMENT)) + "\"";
      json += "}";
     }
   json += "],\n";

   //--- historique : trades fermés (groupés par position) ---------
   json += "\"trades\":[";
   if(HistorySelect(HistoryFromDate, TimeCurrent() + 60))
     {
      int deals = HistoryDealsTotal();
      first = true;

      // 1ère passe : temps/prix d'entrée + commissions des deals IN par position
      long   posIds[];     ArrayResize(posIds, 0);
      double inComm[];     ArrayResize(inComm, 0);
      long   inTime[];     ArrayResize(inTime, 0);
      double inPrice[];    ArrayResize(inPrice, 0);

      for(int i = 0; i < deals; i++)
        {
         ulong dt = HistoryDealGetTicket(i);
         if(dt == 0) continue;
         if(HistoryDealGetInteger(dt, DEAL_ENTRY) != DEAL_ENTRY_IN) continue;
         long pid = HistoryDealGetInteger(dt, DEAL_POSITION_ID);
         int idx = -1;
         for(int k = 0; k < ArraySize(posIds); k++)
            if(posIds[k] == pid) { idx = k; break; }
         if(idx < 0)
           {
            int n = ArraySize(posIds);
            ArrayResize(posIds, n + 1);  ArrayResize(inComm, n + 1);
            ArrayResize(inTime, n + 1);  ArrayResize(inPrice, n + 1);
            posIds[n] = pid; inComm[n] = 0;
            inTime[n] = HistoryDealGetInteger(dt, DEAL_TIME);
            inPrice[n] = HistoryDealGetDouble(dt, DEAL_PRICE);
            idx = n;
           }
         inComm[idx] += HistoryDealGetDouble(dt, DEAL_COMMISSION);
        }

      // 2ème passe : chaque deal OUT = un trade fermé
      for(int i = 0; i < deals; i++)
        {
         ulong dt = HistoryDealGetTicket(i);
         if(dt == 0) continue;
         long entry = HistoryDealGetInteger(dt, DEAL_ENTRY);
         if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT && entry != DEAL_ENTRY_OUT_BY)
            continue;
         long dealType = HistoryDealGetInteger(dt, DEAL_TYPE);
         if(dealType != DEAL_TYPE_BUY && dealType != DEAL_TYPE_SELL)
            continue;   // ignore balance/credit/etc.

         long pid = HistoryDealGetInteger(dt, DEAL_POSITION_ID);
         double commIn = 0; long tIn = 0; double pIn = 0;
         for(int k = 0; k < ArraySize(posIds); k++)
            if(posIds[k] == pid) { commIn = inComm[k]; tIn = inTime[k]; pIn = inPrice[k]; break; }

         if(!first) json += ",";
         first = false;
         // le deal OUT d'un sell ferme une position buy et inversement
         string posType = (dealType == DEAL_TYPE_SELL) ? "buy" : "sell";
         json += "\n{";
         json += "\"ticket\":"      + IntegerToString((long)dt) + ",";
         json += "\"position\":"    + IntegerToString(pid) + ",";
         json += "\"symbol\":\""    + JsonEsc(HistoryDealGetString(dt, DEAL_SYMBOL)) + "\",";
         json += "\"type\":\""      + posType + "\",";
         json += "\"lots\":"        + DoubleToString(HistoryDealGetDouble(dt, DEAL_VOLUME), 2) + ",";
         json += "\"open_time\":\"" + JsonTime((datetime)tIn) + "\",";
         json += "\"close_time\":\"" + JsonTime((datetime)HistoryDealGetInteger(dt, DEAL_TIME)) + "\",";
         json += "\"open_price\":"  + DoubleToString(pIn, 5) + ",";
         json += "\"close_price\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_PRICE), 5) + ",";
         json += "\"commission\":"  + DoubleToString(HistoryDealGetDouble(dt, DEAL_COMMISSION) + commIn, 2) + ",";
         json += "\"swap\":"        + DoubleToString(HistoryDealGetDouble(dt, DEAL_SWAP), 2) + ",";
         json += "\"profit\":"      + DoubleToString(HistoryDealGetDouble(dt, DEAL_PROFIT), 2) + ",";
         json += "\"magic\":"       + IntegerToString(HistoryDealGetInteger(dt, DEAL_MAGIC)) + ",";
         json += "\"comment\":\""   + JsonEsc(HistoryDealGetString(dt, DEAL_COMMENT)) + "\"";
         json += "}";
        }
     }
   json += "]\n}";

   //--- écriture ---------------------------------------------------
   int flags = FILE_WRITE | FILE_TXT | FILE_ANSI;
   if(UseCommonFolder) flags |= FILE_COMMON;
   int h = FileOpen(FileName, flags);
   if(h == INVALID_HANDLE)
     {
      Print("DZ_JsonReporter : impossible d'écrire ", FileName, " (err ", GetLastError(), ")");
      return;
     }
   FileWriteString(h, json);
   FileClose(h);
  }
//+------------------------------------------------------------------+
