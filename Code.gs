/**
 * ==========================================================================
 * 國中生物 數位互動學習單平台 (Bio Learning Sheets Hub)
 * 全站共用後端 API (GAS) - 支援多單元共用、雙向讀寫、出缺席同步、手動補登、防洗板就地更新
 * 
 * 🌟 包含自訂選單：
 *    【🧬 生物學習單工具】
 *       ├── ✨ 一鍵美化所有工作表 (高雅科技藍調)
 *       └── 🧹 智能清理重複繳交紀錄 (保留同名最高分，絕不覆蓋不同學生)
 * ==========================================================================
 */

function isClassSubmissionLocked(sheetId, classId) {
  if (!sheetId || !classId) return false;
  var props = PropertiesService.getScriptProperties();
  return props.getProperty("CLASS_LOCK_" + String(sheetId).trim() + "_" + String(classId).trim()) === "locked";
}

function setClassSubmissionLocked(sheetId, classId, locked) {
  var props = PropertiesService.getScriptProperties();
  var key = "CLASS_LOCK_" + String(sheetId).trim() + "_" + String(classId).trim();
  if (locked) {
    props.setProperty(key, "locked");
  } else {
    props.deleteProperty(key);
  }
}

function doGet(e) {
  try {
    var params = e ? e.parameter : {};
    var action = params.action || "getRecords";
    var sheetId = params.sheetId || params.unitId || params.weekId || "4-2";
    var classId = params.studentClass || "";

    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 0-A. 查詢該班級目前是否被老師「🔒 暫停收卷」鎖定
    if (action === "getClassLock") {
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: classId,
        isLocked: isClassSubmissionLocked(sheetId, classId)
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 0-A2. 重新整理 4-1 教師總表（補算今日舊版空白小組成績與缺漏明細）
    if (action === "refresh41Summary") {
      refreshNervousSummary();
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "已重新計算並更新 4-1 神經系統教師總表！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 0-A3. 跨平板即時查詢本班已登記之小組名單與進度（自動帶入全組座號＋偵測組員是否已在別組）
    if (action === "getGroupRoster") {
      var rosterClass = String(classId || "").trim();
      var rosterGroups = [];
      if (rosterClass) {
        if (sheetId === "4-1") {
          var gSheetR = readNervousRecords(ss, true);
          if (gSheetR && gSheetR.getLastRow() > 1) {
            var gRowsR = gSheetR.getRange(2, 1, gSheetR.getLastRow() - 1, 8).getValues();
            for (var ri = 0; ri < gRowsR.length; ri++) {
              var gr = gRowsR[ri];
              if (String(gr[1] || "").trim() === rosterClass) {
                var gNumR = String(parseInt(String(gr[2] || "").replace(/^'/, ""), 10) || gr[4] || "").trim();
                var gDetR = nervousDetail(gr[7]);
                var gMemR = parseRowMembers(gr[3], gDetR);
                var gMissR = getNervousGroupMissingInfo(gDetR, gMemR);
                var gScoreR = (gr[5] !== "" && gr[5] != null && isFinite(Number(gr[5]))) ? Number(gr[5]) : scoreNervousGroup(gDetR).score;
                rosterGroups.push({
                  groupNum: gNumR,
                  members: gMemR,
                  score: gScoreR,
                  complete: gMissR.complete,
                  missingTasks: gMissR.missingTasks,
                  unclaimedMembers: gMissR.unclaimedMembers,
                  totalTasks: 9,
                  completedTasks: Math.max(0, 9 - gMissR.missingTasks.length)
                });
              }
            }
          }
        } else if (sheetId === "4-2") {
          var s42R = getEndocrineRawSheet(ss, false);
          if (s42R && s42R.getLastRow() > 1) {
            var rows42R = s42R.getRange(2, 1, s42R.getLastRow() - 1, 8).getValues();
            for (var r2 = 0; r2 < rows42R.length; r2++) {
              var row2 = rows42R[r2];
              if (String(row2[1] || "").trim() === rosterClass && String(row2[4] || "").trim() === "group") {
                var det2 = nervousDetail(row2[7]);
                var gNum2 = String((det2 && det2.groupNum) || parseInt(String(row2[2] || "").replace(/^'/, ""), 10) || "").trim();
                var mem2 = nervousMembers((det2 && det2.members) || String(row2[3] || ""));
                var miss2 = getEndocrineGroupMissingInfo(det2, mem2);
                rosterGroups.push({
                  groupNum: gNum2,
                  members: mem2,
                  score: Number(row2[5] || 0),
                  complete: miss2.complete,
                  missingTasks: miss2.missingTasks,
                  unclaimedMembers: miss2.unclaimedMembers,
                  totalTasks: 15,
                  completedTasks: Math.max(0, 15 - miss2.missingTasks.length)
                });
              }
            }
          }
        }
      }
      if (rosterClass && (sheetId === "4-1" || sheetId === "4-2")) {
        var gDraftSheetR = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
        if (gDraftSheetR && gDraftSheetR.getLastRow() > 1) {
          var officialOccupiedSeats = new Set();
          rosterGroups.forEach(function(rg) {
            (rg.members || []).forEach(function(m) { officialOccupiedSeats.add(m); });
          });
          var gdRowsR = gDraftSheetR.getRange(2, 1, gDraftSheetR.getLastRow() - 1, 7).getValues();
          for (var gdiR = 0; gdiR < gdRowsR.length; gdiR++) {
            var gdrR = gdRowsR[gdiR];
            if (String(gdrR[1] || "").trim() !== rosterClass) continue;
            var gdNumR = String(parseInt(String(gdrR[2] || "").replace(/^'/, ""), 10) || "").trim();
            if (!gdNumR) continue;
            if (rosterGroups.some(function(g) { return String(g.groupNum) === gdNumR; })) continue;
            var gdDetR = nervousDetail(gdrR[6]);
            var gdMemR = parseRowMembers(gdrR[3], gdDetR);
            // 防幽靈暫存搶佔名額：無完整組員名單或全員已正式登記於他組之暫存，不放入查組清單
            if (gdMemR.length < 3) continue;
            if (gdMemR.every(function(m) { return officialOccupiedSeats.has(m); })) continue;
            var gdMissR = sheetId === "4-1"
              ? getNervousGroupMissingInfo(gdDetR, gdMemR)
              : getEndocrineGroupMissingInfo(gdDetR, gdMemR);
            var gdTotalR = sheetId === "4-1" ? 9 : 15;
            rosterGroups.push({
              groupNum: gdNumR,
              members: gdMemR,
              score: Number(gdrR[5] || 0),
              complete: gdMissR.complete,
              missingTasks: gdMissR.missingTasks,
              unclaimedMembers: gdMissR.unclaimedMembers,
              totalTasks: gdTotalR,
              completedTasks: Math.max(0, gdTotalR - gdMissR.missingTasks.length),
              isDraft: true
            });
          }
        }
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: rosterClass,
        groups: rosterGroups
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 0-B2. 跨平板載入小組雲端暫存進度（不影響正式成績）
    if (action === "getGroupDraft") {
      var gdClass = String(params.studentClass || "").trim();
      var gdNumParam = String(params.groupNum || "").replace(/^0+/, "").trim();
      var gdSheet = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
      var gdFound = null;
      if (gdSheet && gdSheet.getLastRow() > 1 && gdClass && gdNumParam) {
        var gdData = gdSheet.getRange(2, 1, gdSheet.getLastRow() - 1, 7).getValues();
        for (var gdi = gdData.length - 1; gdi >= 0; gdi--) {
          var rowG = gdData[gdi];
          var rNumG = String(parseInt(String(rowG[2] || "").replace(/^'/, ""), 10) || "").trim();
          if (String(rowG[1] || "").trim() === gdClass && rNumG === gdNumParam) {
            var detG = nervousDetail(rowG[6]);
            var memG = parseRowMembers(rowG[3], detG);
            var missG = sheetId === "4-1"
              ? getNervousGroupMissingInfo(detG, memG)
              : getEndocrineGroupMissingInfo(detG, memG);
            var totalG = sheetId === "4-1" ? 9 : 15;
            gdFound = {
              timestamp: rowG[0],
              studentClass: gdClass,
              groupNum: gdNumParam,
              members: memG,
              completedTasks: Math.max(0, totalG - missG.missingTasks.length),
              totalTasks: totalG,
              previewScore: Number(rowG[5] || 0),
              complete: missG.complete,
              missingTasks: missG.missingTasks,
              unclaimedMembers: missG.unclaimedMembers,
              draftData: detG
            };
            break;
          }
        }
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: gdClass,
        groupNum: gdNumParam,
        hasDraft: !!gdFound,
        draft: gdFound
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 0-B. 跨節課跨平板載入雲端暫存進度（或既有正式交卷紀錄供訂正）
    if (action === "getDraft") {
      var targetClass = String(params.studentClass || "").trim();
      var rawSeat = parseInt(params.studentSeat || "", 10);
      var targetSeat = (!isNaN(rawSeat) && rawSeat > 0) ? String(rawSeat).padStart(2, '0') : String(params.studentSeat || "").trim();
      var targetName = String(params.studentName || "").trim();
      var lockedNow = isClassSubmissionLocked(sheetId, targetClass);

      var officialSheetName = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
      var officialSheet = sheetId === "4-2" ? getEndocrineRawSheet(ss, false) : ss.getSheetByName(officialSheetName);
      var submittedInfo = null;

      if (officialSheet && officialSheet.getLastRow() > 1 && targetClass && targetName) {
        var oData = officialSheet.getDataRange().getValues();
        for (var oi = oData.length - 1; oi >= 1; oi--) {
          var oRow = oData[oi];
          if (String(oRow[1] || "").trim() === targetClass && String(oRow[3] || "").trim() === targetName) {
            var parsedAns = {};
            try { parsedAns = typeof oRow[7] === "string" ? JSON.parse(oRow[7]) : (oRow[7] || {}); } catch (err) {}
            var meta = parsedAns._meta || {};
            submittedInfo = {
              timestamp: oRow[0],
              firstScore: typeof meta.firstScore === "number" ? meta.firstScore : Number(oRow[5] || 0),
              latestScore: typeof meta.latestScore === "number" ? meta.latestScore : Number(oRow[5] || 0),
              submitCount: meta.submitCount || 1,
              answers: parsedAns
            };
            break;
          }
        }
      }

      var draftSheetName = "單元" + sheetId + "暫存進度";
      var draftSheet = ss.getSheetByName(draftSheetName);
      var draftInfo = null;

      if (draftSheet && draftSheet.getLastRow() > 1 && targetClass && targetName) {
        var dData = draftSheet.getDataRange().getValues();
        for (var di = dData.length - 1; di >= 1; di--) {
          var dRow = dData[di];
          if (String(dRow[1] || "").trim() === targetClass && String(dRow[3] || "").trim() === targetName) {
            var parsedDraft = {};
            try { parsedDraft = typeof dRow[6] === "string" ? JSON.parse(dRow[6]) : (dRow[6] || {}); } catch (err) {}
            draftInfo = {
              timestamp: dRow[0],
              studentSeat: String(dRow[2] || "").replace(/^'/, ""),
              progressCount: Number(dRow[4] || 0),
              previewScore: Number(dRow[5] || 0),
              draftData: parsedDraft
            };
            break;
          }
        }
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: targetClass,
        studentSeat: targetSeat,
        studentName: targetName,
        isLocked: lockedNow,
        hasDraft: !!draftInfo,
        draft: draftInfo,
        alreadySubmitted: !!submittedInfo,
        submitted: submittedInfo
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 1. 讀取指定單元學習單的繳交紀錄
    if (action === "getRecords") {
      var sheetName = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
      var sheet = sheetId === "4-1" ? readNervousRecords(ss, false) : (sheetId === "4-2" ? getEndocrineRawSheet(ss, false) : ss.getSheetByName(sheetName));
      
      // 相容舊命名格式
      if (!sheet && (sheetId !== "4-1" || !nervousCohort())) sheet = ss.getSheetByName("第" + sheetId + "週作答紀錄");
      if (!sheet && (sheetId !== "4-1" || !nervousCohort())) sheet = ss.getSheetByName("作答紀錄_" + sheetId);

      var records = [];
      var groupRecords = [];

      if (sheet && sheet.getLastRow() > 1) {
        var data = sheet.getDataRange().getValues();
        // 表頭: [時間戳記, 班級, 座號, 姓名, 組別/模式, 系統初評分數, 評分明細, 作答詳情 (JSON)]
        for (var i = 1; i < data.length; i++) {
          var row = data[i];
          var rowClass = String(row[1] || "").trim();
          if (!classId || rowClass === String(classId).trim()) {
            var rawSeatNum = parseInt(String(row[2] || "").replace(/^'/, ""), 10);
            var seatStr = (!isNaN(rawSeatNum) && rawSeatNum > 0) ? String(rawSeatNum).padStart(2, '0') : String(row[2] || "").replace(/^'/, "").trim();
            var rowModeStr = String(row[4] || "").trim();
            var ansParsed = null;
            var firstScore = Number(row[5] || 0);
            var latestScore = firstScore;
            var submitCount = 1;
            var revisionHistory = [];
            try {
              ansParsed = typeof row[7] === "string" ? JSON.parse(row[7]) : row[7];
              if (ansParsed && ansParsed._meta) {
                if (typeof ansParsed._meta.firstScore === "number") firstScore = ansParsed._meta.firstScore;
                if (typeof ansParsed._meta.latestScore === "number") latestScore = ansParsed._meta.latestScore;
                if (ansParsed._meta.submitCount) submitCount = ansParsed._meta.submitCount;
                if (Array.isArray(ansParsed._meta.history)) revisionHistory = ansParsed._meta.history;
              }
            } catch (e) {}

            // 若為 4-2 小組紀錄，歸入 groupRecords，避免誤與個人座號 01~08 混雜
            if (sheetId === "4-2" && (rowModeStr === "group" || (ansParsed && ansParsed.groupNum && !ansParsed.seat))) {
              var gNum42 = String((ansParsed && ansParsed.groupNum) || rawSeatNum || seatStr).replace(/^0+/, "");
              var gMembers42 = nervousMembers((ansParsed && ansParsed.members) || String(row[3] || ""));
              var gMissing42 = getEndocrineGroupMissingInfo(ansParsed || {}, gMembers42);
              groupRecords.push({
                timestamp: row[0],
                studentClass: rowClass,
                groupNum: gNum42,
                members: gMembers42,
                score: Number(row[5] || 0),
                complete: gMissing42.complete,
                missingTasks: gMissing42.missingTasks,
                unclaimedMembers: gMissing42.unclaimedMembers,
                scoreBreakdown: String(row[6] || ""),
                detail: ansParsed || {}
              });
              continue;
            }

            records.push({
              timestamp: row[0],
              studentClass: row[1],
              studentSeat: seatStr,
              studentName: row[3],
              studentGroup: row[4],
              score: row[5],
              firstScore: firstScore,
              latestScore: latestScore,
              submitCount: submitCount,
              revisionHistory: revisionHistory,
              scoreBreakdown: row[6],
              answers: row[7]
            });
          }
        }
      }

      // 同步讀取 4-1 小組作答紀錄（供儀表板即時顯示第 1~8 組分數、缺漏題目與未認領組員）
      if (sheetId === "4-1") {
        var gSheet41 = readNervousRecords(ss, true);
        if (gSheet41 && gSheet41.getLastRow() > 1) {
          var gRows41 = gSheet41.getRange(2, 1, gSheet41.getLastRow() - 1, 8).getValues();
          for (var gi = 0; gi < gRows41.length; gi++) {
            var gRow = gRows41[gi];
            var gCls = String(gRow[1] || "").trim();
            if (!classId || gCls === String(classId).trim()) {
              var gNumRaw = parseInt(String(gRow[2] || "").replace(/^'/, ""), 10);
              var gNumStr = !isNaN(gNumRaw) && gNumRaw > 0 ? String(gNumRaw) : String(gRow[4] || gRow[2] || "").replace(/^'/, "").trim();
              var gDetail = nervousDetail(gRow[7]);
              var gMembers = parseRowMembers(gRow[3], gDetail);
              var gMissing = getNervousGroupMissingInfo(gDetail, gMembers);
              var gSavedScore = (gRow[5] !== "" && gRow[5] != null && isFinite(Number(gRow[5]))) ? Number(gRow[5]) : scoreNervousGroup(gDetail).score;
              groupRecords.push({
                timestamp: gRow[0],
                studentClass: gCls,
                groupNum: gNumStr,
                members: gMembers,
                score: gSavedScore,
                complete: gMissing.complete,
                missingTasks: gMissing.missingTasks,
                unclaimedMembers: gMissing.unclaimedMembers,
                scoreBreakdown: String(gRow[6] || ""),
                detail: gDetail,
                tasks: nervousGroupTasks(gDetail)
              });
            }
          }
        }
      }

      // 同步讀取跨節課雲端暫存進度（供儀表板顯示 🟡 作答中 / 已暫存 X/7 關）
      var drafts = [];
      var draftSheet = ss.getSheetByName("單元" + sheetId + "暫存進度");
      if (draftSheet && draftSheet.getLastRow() > 1) {
        var dRows = draftSheet.getDataRange().getValues();
        for (var dr = 1; dr < dRows.length; dr++) {
          var dRow = dRows[dr];
          var dClass = String(dRow[1] || "").trim();
          if (!classId || dClass === String(classId).trim()) {
            var dSeatNum = parseInt(String(dRow[2] || "").replace(/^'/, ""), 10);
            var dSeatStr = (!isNaN(dSeatNum) && dSeatNum > 0) ? String(dSeatNum).padStart(2, '0') : String(dRow[2] || "").replace(/^'/, "").trim();
            drafts.push({
              timestamp: dRow[0],
              studentClass: dClass,
              studentSeat: dSeatStr,
              studentName: String(dRow[3] || "").trim(),
              progressCount: Number(dRow[4] || 0),
              previewScore: Number(dRow[5] || 0),
              draftData: dRow[6]
            });
          }
        }
      }

            // 同步讀取跨節課小組雲端暫存進度（供儀表板顯示 🟡 小組暫存中黃卡＋一鍵轉正式）
      var groupDrafts = [];
      if (sheetId === "4-1" || sheetId === "4-2") {
        var gDraftSheet = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
        if (gDraftSheet && gDraftSheet.getLastRow() > 1) {
          var gdRows = gDraftSheet.getRange(2, 1, gDraftSheet.getLastRow() - 1, 7).getValues();
          for (var gdr = 0; gdr < gdRows.length; gdr++) {
            var gdRow = gdRows[gdr];
            var gdCls = String(gdRow[1] || "").trim();
            if (!classId || gdCls === String(classId).trim()) {
              var gdNum = String(parseInt(String(gdRow[2] || "").replace(/^'/, ""), 10) || "").trim();
              if (!gdNum) continue;
              var gdDetail = nervousDetail(gdRow[6]);
              var gdMembers = parseRowMembers(gdRow[3], gdDetail);
              var gdMiss = sheetId === "4-1"
                ? getNervousGroupMissingInfo(gdDetail, gdMembers)
                : getEndocrineGroupMissingInfo(gdDetail, gdMembers);
              var gdTotal = sheetId === "4-1" ? 9 : 15;
              var gdCompleted = Math.max(0, gdTotal - gdMiss.missingTasks.length);
              var gdScore = (gdRow[5] !== "" && gdRow[5] != null && isFinite(Number(gdRow[5])))
                ? Number(gdRow[5])
                : (sheetId === "4-1" ? scoreNervousGroup(gdDetail).score : scoreEndocrineGroup(gdDetail).score);
              var gdItem = {
                timestamp: gdRow[0],
                studentClass: gdCls,
                groupNum: gdNum,
                members: gdMembers,
                completedTasks: gdCompleted,
                totalTasks: gdTotal,
                previewScore: gdScore,
                complete: gdMiss.complete,
                missingTasks: gdMiss.missingTasks,
                unclaimedMembers: gdMiss.unclaimedMembers,
                detail: gdDetail
              };
              if (sheetId === "4-1") gdItem.tasks = nervousGroupTasks(gdDetail);
              groupDrafts.push(gdItem);
            }
          }
        }
      }

      // 同步讀取出缺席紀錄
      var attSheet = ss.getSheetByName("出缺席紀錄");
      var attendance = { absentSeats: [], expectedCount: 30 };
      if (attSheet && attSheet.getLastRow() > 1) {
        var attData = attSheet.getDataRange().getValues();
        for (var j = attData.length - 1; j >= 1; j--) {
          var aRow = attData[j];
          if (String(aRow[1]).trim() === String(classId).trim() && String(aRow[2]).trim() === (sheetId === "4-1" ? nervousAttendanceId() : String(sheetId).trim())) {
            attendance = {
              expectedCount: Number(aRow[3]) || 30,
              absentSeats: String(aRow[4] || "").split(',').map(function(s) { return s.trim(); }).filter(Boolean)
            };
            break;
          }
        }
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: classId,
        isLocked: isClassSubmissionLocked(sheetId, classId),
        records: records,
        groupRecords: groupRecords,
        groupDrafts: groupDrafts,
        drafts: drafts,
        attendance: attendance,
        cohort: sheetId === "4-1" ? nervousCohort() : ""
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === "refreshSummary") {
      if (sheetId === "4-1") {
        updateNervousSummary(ss);
      } else if (sheetId === "4-2") {
        updateEndocrineSummary(ss);
      }
      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        message: "✅ 已更新單元 " + sheetId + " 成績總覽表（個人＋小組採計平均）！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: "國中生物數位學習單共用 API 運作正常",
      timestamp: new Date().toISOString()
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  var groupLock;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "warning",
        message: "無有效 POST 資料"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var rawData = e.postData.contents;
    var data = JSON.parse(rawData);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetId = data.sheetId || data.unitId || data.weekId || "4-2";

    if (sheetId === "4-1" && data.action !== "saveDraft" && data.action !== "saveGroupDraft" && data.action !== "setClassLock" && data.action !== "saveAttendance") {
      groupLock = LockService.getScriptLock();
      groupLock.waitLock(15000);
      prepareNervousSheets(ss);
      if (data.mode === "group" && !data.action) return submitNervousGroup(ss, data);
    }

    if (sheetId === "4-2" && ((data.mode === "group" && !data.action) || data.action === "promoteGroupDraft" || data.action === "manualGroupGrade")) {
      groupLock = LockService.getScriptLock();
      groupLock.waitLock(15000);
      if (data.mode === "group" && !data.action) return submitEndocrineGroup(ss, data);
    }

    // 模式 A-2：☁️ 小組背景雲端暫存（無鎖定 LockService、跨平板逐題非破壞合併）
    if (data.action === "saveGroupDraft") {
      return handleSaveGroupDraft(ss, sheetId, data);
    }

    // 模式 B5：✅ 教師儀表板一鍵將「🟡 小組雲端暫存」轉為正式小組成績
    if (data.action === "promoteGroupDraft") {
      return handlePromoteGroupDraft(ss, sheetId, data);
    }

    // 模式 B6：✍️ 教師儀表板手動補登小組成績（支援核對平板補登，直接標記 complete: true）
    if (data.action === "manualGroupGrade") {
      return handleManualGroupGrade(ss, sheetId, data);
    }

    if (data.action === "refreshSummary") {
      if (sheetId === "4-1") updateNervousSummary(ss);
      else if (sheetId === "4-2") updateEndocrineSummary(ss);
      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        message: "✅ 已更新單元 " + sheetId + " 成績總覽表（個人＋小組採計平均）！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 A-0：教師儀表板切換「🔓 開放作答 / 🔒 下課暫停收卷」開關
    if (data.action === "setClassLock") {
      var lockClass = String(data.studentClass || "").trim();
      var shouldLock = Boolean(data.isLocked);
      setClassSubmissionLocked(sheetId, lockClass, shouldLock);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sheetId: sheetId,
        studentClass: lockClass,
        isLocked: shouldLock,
        message: shouldLock ? ("🔒 已鎖定【" + lockClass + " 班】暫停收卷！") : ("🔓 已開放【" + lockClass + " 班】作答與交卷！")
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 A-1：學生跨節課雲端暫存進度（不鎖定、不覆蓋正式分數，非破壞欄位合併：補寫後面絕不覆蓋前面已填答案！）
    if (data.action === "saveDraft") {
      var draftClass = String(data.studentClass || data.class || "").trim();
      var draftRawSeat = parseInt(data.studentSeat || "", 10);
      var draftSeat = (!isNaN(draftRawSeat) && draftRawSeat > 0) ? String(draftRawSeat).padStart(2, '0') : String(data.studentSeat || "").trim();
      var draftName = String(data.studentName || "").trim();

      if (isClassSubmissionLocked(sheetId, draftClass)) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "locked",
          message: "🔒 目前為下課鎖定時段，老師已暫停收卷與雲端存檔，請待上課開放後再繼續！"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var draftSheetName = "單元" + sheetId + "暫存進度";
      var draftSheet = ss.getSheetByName(draftSheetName);
      if (!draftSheet) {
        draftSheet = ss.insertSheet(draftSheetName);
        draftSheet.appendRow(["最後暫存時間", "班級", "座號", "姓名", "已完成關數", "目前預估分", "草稿內容 (JSON)"]);
        draftSheet.setFrozenRows(1);
      }

      var incomingDraftObj = {};
      try {
        incomingDraftObj = typeof data.draftData === "object" && data.draftData !== null
          ? JSON.parse(JSON.stringify(data.draftData))
          : (JSON.parse(String(data.draftData || "{}")) || {});
      } catch (e) {
        incomingDraftObj = {};
      }

      var matchingDraftRows = [];
      if (draftSheet.getLastRow() > 1 && draftClass && draftName) {
        var existingDrafts = draftSheet.getRange(2, 2, draftSheet.getLastRow() - 1, 6).getValues();
        for (var drIdx = 0; drIdx < existingDrafts.length; drIdx++) {
          if (String(existingDrafts[drIdx][0]).trim() === draftClass && String(existingDrafts[drIdx][2]).trim() === draftName) {
            matchingDraftRows.push({
              rowNum: drIdx + 2,
              progressCount: Number(existingDrafts[drIdx][3] || 0),
              previewScore: Number(existingDrafts[drIdx][4] || 0),
              rawJson: existingDrafts[drIdx][5]
            });
          }
        }
      }

      var existingDraftRow = matchingDraftRows.length > 0 ? matchingDraftRows[0].rowNum : -1;
      var mergedObj = {};
      var preservedCount = 0;
      var existingMaxProgress = 0;
      var existingMaxScore = 0;

      if (matchingDraftRows.length > 0) {
        for (var mr = 0; mr < matchingDraftRows.length; mr++) {
          var mRow = matchingDraftRows[mr];
          if (mRow.progressCount > existingMaxProgress) existingMaxProgress = mRow.progressCount;
          if (mRow.previewScore > existingMaxScore) existingMaxScore = mRow.previewScore;
          var parsedOld = {};
          try {
            parsedOld = typeof mRow.rawJson === "string" ? (JSON.parse(mRow.rawJson) || {}) : (mRow.rawJson || {});
          } catch (e) {
            parsedOld = {};
          }
          mergedObj = mergeIndividualDraftData(mergedObj, parsedOld);
        }
        var mergeRes = mergeIndividualDraftDataWithStats(mergedObj, incomingDraftObj);
        mergedObj = mergeRes.merged;
        preservedCount = mergeRes.preservedCount;
      } else {
        mergedObj = incomingDraftObj;
      }

      if (draftClass) mergedObj.class = draftClass;
      if (draftSeat) mergedObj.seat = draftSeat;
      if (draftName) mergedObj.name = draftName;

      var finalProgress = Number(data.progressCount || 0);
      var finalScore = Number(data.previewScore || 0);

      if (sheetId === "4-2") {
        var stats42 = computeEndocrineIndividualDraftStats(mergedObj);
        finalProgress = stats42.progressCount;
        finalScore = stats42.previewScore;
      } else if (sheetId === "4-1") {
        var stats41 = computeNervousIndividualDraftStats(mergedObj);
        finalProgress = stats41.progressCount;
        finalScore = stats41.previewScore;
      } else if (matchingDraftRows.length > 0) {
        finalProgress = Math.max(existingMaxProgress, Number(data.progressCount || 0));
        finalScore = preservedCount > 0 ? Math.max(existingMaxScore, Number(data.previewScore || 0)) : Number(data.previewScore || 0);
      }

      var draftRowValues = [
        data.timestamp || new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }),
        draftClass,
        "'" + draftSeat,
        draftName || "未具名",
        finalProgress,
        finalScore,
        JSON.stringify(mergedObj)
      ];

      if (existingDraftRow > 0) {
        draftSheet.getRange(existingDraftRow, 1, 1, 7).setValues([draftRowValues]);
        // 若先前有重複暫存列（如同人兩筆舊資料），由下往上清掉避免干擾
        for (var delIdx = matchingDraftRows.length - 1; delIdx >= 1; delIdx--) {
          draftSheet.deleteRow(matchingDraftRows[delIdx].rowNum);
        }
        SpreadsheetApp.flush();
      } else {
        safeAppendRow(draftSheet, draftRowValues);
      }

      var totalStepsMsg = sheetId === "4-1" ? 5 : 7;
      var stageMsg = finalProgress < totalStepsMsg
        ? ("☁️ 階段進度已暫存（完成 " + finalProgress + "/" + totalStepsMsg + " 關｜目前階段得分 " + finalScore + " 分）。下節課只要補寫剩餘 " + (totalStepsMsg - finalProgress) + " 關，先前答案不會消失，最後會自動合併加總計算最終總分！")
        : ("☁️ 全部 " + totalStepsMsg + " 關皆已暫存（目前預估 " + finalScore + " 分），請記得按下「正式交卷」入帳喔！");
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        merged: existingDraftRow > 0,
        preservedCount: preservedCount,
        progressCount: finalProgress,
        previewScore: finalScore,
        draftData: mergedObj,
        message: preservedCount > 0
          ? ("☁️ 已自動合併保留您先前填寫的 " + preservedCount + " 個欄位！" + stageMsg)
          : stageMsg
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 A：教師儀表板一鍵儲存出缺席與請假座號
    if (data.action === "saveAttendance") {
      var attSheet = ss.getSheetByName("出缺席紀錄");
      if (!attSheet) {
        attSheet = ss.insertSheet("出缺席紀錄");
        attSheet.appendRow(["時間戳記", "班級", "單元編號", "實到應交人數", "請假座號名單", "未交座號名單", "備註"]);
        formatAttendanceSheet(attSheet);
      }

      safeAppendRow(attSheet, [
        new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }),
        data.studentClass,
        sheetId === "4-1" ? nervousAttendanceId() : sheetId,
        data.expectedCount,
        (data.absentSeats || []).join(", "),
        (data.unsubmittedSeats || []).join(", "),
        "由教師即時儀表板同步"
      ]);

      if (sheetId === "4-1") updateNervousSummary(ss);
      if (sheetId === "4-2") updateEndocrineSummary(ss);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "出缺席紀錄已成功儲存至試算表【出缺席紀錄】分頁！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 B：教師一鍵裁決座號轉移 (Plan B 核心支援，免開試算表)
    if (data.action === "reassignSeat") {
      var sheetName = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
      var sheet = sheetId === "4-2" ? getEndocrineRawSheet(ss, false) : ss.getSheetByName(sheetName);
      if (!sheet && (sheetId !== "4-1" || !nervousCohort())) sheet = ss.getSheetByName("第" + sheetId + "週作答紀錄");
      if (!sheet && (sheetId !== "4-1" || !nervousCohort())) sheet = ss.getSheetByName("作答紀錄_" + sheetId);

      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "error",
          message: "找不到工作表：" + sheetName
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var targetClass = String(data.studentClass || "").trim();
      var studentName = String(data.studentName || "").trim();
      var rawNewSeat = parseInt(data.newSeat, 10);
      var newSeatStr = (!isNaN(rawNewSeat) && rawNewSeat > 0) ? String(rawNewSeat).padStart(2, '0') : String(data.newSeat || "").padStart(2, '0');

      var targetRow = -1;
      var rowCount = sheet.getLastRow();
      if (rowCount > 1) {
        var values = sheet.getRange(2, 1, rowCount - 1, 4).getValues();
        for (var i = 0; i < values.length; i++) {
          var rClass = String(values[i][1]).trim();
          var rName = String(values[i][3]).trim();
          if (rClass === targetClass && rName === studentName &&
              (sheetId !== "4-1" || nervousSeat(values[i][2]) === nervousSeat(data.oldSeat))) {
            targetRow = i + 2;
            break;
          }
        }
      }

      if (targetRow > 0) {
        // 更新座號為新座號 (加上單引號保留前導 0)
        sheet.getRange(targetRow, 3).setValue("'" + newSeatStr);

        // 同步更新 answers JSON 中的 studentSeat
        try {
          var ansCell = sheet.getRange(targetRow, 8).getValue();
          if (ansCell) {
            var ansObj = typeof ansCell === "string" ? JSON.parse(ansCell) : ansCell;
            if (ansObj && typeof ansObj === "object") {
              ansObj.studentSeat = newSeatStr;
              sheet.getRange(targetRow, 8).setValue(JSON.stringify(ansObj));
            }
          }
        } catch (e) {}

        // 重新依班級、座號排序並美化格式
        try {
          safeSortSheet(sheet, [
            { column: 2, ascending: true },
            { column: 3, ascending: true }
          ]);
          formatBioSheet(sheet);
        } catch (e) {}

        if (sheetId === "4-1") updateNervousSummary(ss);
        if (sheetId === "4-2") updateEndocrineSummary(ss);
        return ContentService.createTextOutput(JSON.stringify({
          status: "success",
          message: "已成功將 " + studentName + " 座號轉移至 " + newSeatStr + " 號！"
        })).setMimeType(ContentService.MimeType.JSON);
      } else {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "試算表中未找到學生 " + studentName + " 之紀錄！"
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    // 模式 B2：🔄 教師儀表板一鍵搬移小組組別（解決學生選錯組別佔走他組位置）
    if (data.action === "reassignGroup") {
      var targetClassG = String(data.studentClass || "").trim();
      var oldG = String(data.oldGroupNum || "").replace(/^0+/, "").trim();
      var newG = String(data.newGroupNum || "").replace(/^0+/, "").trim();
      if (!targetClassG || !/^[1-8]$/.test(oldG) || !/^[1-8]$/.test(newG) || oldG === newG) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "請選擇正確的班級與目標組別（1～8 組，且不可與原組別相同）。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var is41G = (sheetId === "4-1");
      var gSheetMove = is41G ? readNervousRecords(ss, true) : (sheetId === "4-2" ? getEndocrineRawSheet(ss, false) : ss.getSheetByName("單元" + sheetId + "作答紀錄"));
      if (!gSheetMove || gSheetMove.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "找不到對應的小組作答紀錄工作表。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var gValsMove = gSheetMove.getRange(2, 1, gSheetMove.getLastRow() - 1, 8).getValues();
      var srcRowIdx = -1;
      var destRowIdx = -1;
      for (var gm = 0; gm < gValsMove.length; gm++) {
        var rCls = String(gValsMove[gm][1] || "").trim();
        var rSeatG = String(parseInt(String(gValsMove[gm][2] || "").replace(/^'/, ""), 10) || "").trim();
        var rModeG = String(gValsMove[gm][4] || "").trim();
        if (rCls !== targetClassG) continue;
        if (!is41G && rModeG !== "group") continue;
        if (rSeatG === oldG) srcRowIdx = gm + 2;
        if (rSeatG === newG) destRowIdx = gm + 2;
      }

      if (srcRowIdx < 0) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "找不到 " + targetClassG + " 班 第 " + oldG + " 組的紀錄。"
        })).setMimeType(ContentService.MimeType.JSON);
      }
      if (destRowIdx > 0) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: targetClassG + " 班 第 " + newG + " 組目前已有紀錄！若第 " + oldG + " 組是重複誤交，請直接按「🗑️ 刪除此誤交組別」釋放名額即可。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var newSeatPadded = String(newG).padStart(2, '0');
      gSheetMove.getRange(srcRowIdx, 3).setValue("'" + newSeatPadded);
      if (is41G) gSheetMove.getRange(srcRowIdx, 5).setValue(newG);
      try {
        var gJsonRaw = gSheetMove.getRange(srcRowIdx, 8).getValue();
        var gJsonObj = typeof gJsonRaw === "string" ? JSON.parse(gJsonRaw) : (gJsonRaw || {});
        if (gJsonObj && typeof gJsonObj === "object") {
          gJsonObj.groupNum = newG;
          gSheetMove.getRange(srcRowIdx, 8).setValue(JSON.stringify(gJsonObj));
        }
      } catch (e) {}

      try {
        safeSortSheet(gSheetMove, [
          { column: 2, ascending: true },
          { column: 3, ascending: true }
        ]);
      } catch (e) {}

      if (is41G) updateNervousSummary(ss);
      if (sheetId === "4-2") updateEndocrineSummary(ss);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "✅ 已成功將 " + targetClassG + " 班 第 " + oldG + " 組搬移至【第 " + newG + " 組】，原第 " + oldG + " 組名額已釋放！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 B3：🗑️ 教師儀表板一鍵刪除誤交小組紀錄（立即釋放被誤佔組別名額）
    if (data.action === "deleteGroup") {
      var delClassG = String(data.studentClass || "").trim();
      var delG = String(data.groupNum || "").replace(/^0+/, "").trim();
      if (!delClassG || !/^[1-8]$/.test(delG)) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "請指定要刪除的班級與組別（1～8 組）。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var is41Del = (sheetId === "4-1");
      var gSheetDel = is41Del ? readNervousRecords(ss, true) : (sheetId === "4-2" ? getEndocrineRawSheet(ss, false) : ss.getSheetByName("單元" + sheetId + "作答紀錄"));
      if (!gSheetDel || gSheetDel.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "找不到對應的小組作答紀錄工作表。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var gValsDel = gSheetDel.getRange(2, 1, gSheetDel.getLastRow() - 1, 8).getValues();
      var deletedCount = 0;
      for (var gd = gValsDel.length - 1; gd >= 0; gd--) {
        var dCls = String(gValsDel[gd][1] || "").trim();
        var dSeatG = String(parseInt(String(gValsDel[gd][2] || "").replace(/^'/, ""), 10) || "").trim();
        var dModeG = String(gValsDel[gd][4] || "").trim();
        if (dCls === delClassG && dSeatG === delG && (is41Del || dModeG === "group")) {
          gSheetDel.deleteRow(gd + 2);
          deletedCount++;
        }
      }

      if (deletedCount > 0) {
        // 同步清除同班同組的雲端暫存列，避免刪完正式紀錄又冒出幽靈黃卡
        var gDraftClean = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
        if (gDraftClean && gDraftClean.getLastRow() > 1) {
          var gdcVals = gDraftClean.getRange(2, 1, gDraftClean.getLastRow() - 1, 3).getValues();
          for (var gdc = gdcVals.length - 1; gdc >= 0; gdc--) {
            var dcCls = String(gdcVals[gdc][1] || "").trim();
            var dcGrp = String(parseInt(String(gdcVals[gdc][2] || "").replace(/^'/, ""), 10) || "").trim();
            if (dcCls === delClassG && dcGrp === delG) gDraftClean.deleteRow(gdc + 2);
          }
        }
        SpreadsheetApp.flush();
        if (is41Del) updateNervousSummary(ss);
        if (sheetId === "4-2") updateEndocrineSummary(ss);
        return ContentService.createTextOutput(JSON.stringify({
          status: "success",
          message: "✅ 已移除 " + delClassG + " 班 第 " + delG + " 組的誤交紀錄（含雲端暫存），第 " + delG + " 組名額已釋放！"
        })).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "warning",
        message: "找不到 " + delClassG + " 班 第 " + delG + " 組的紀錄。"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 B3b：🗑️ 教師儀表板一鍵刪除誤存「小組雲端暫存」（不影響正式紀錄）
    if (data.action === "deleteGroupDraft") {
      var ddClass = String(data.studentClass || "").trim();
      var ddGrp = String(data.groupNum || "").replace(/^0+/, "").trim();
      if (!ddClass || !/^[1-8]$/.test(ddGrp)) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "請指定要刪除暫存的班級與組別（1～8 組）。"
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var ddSheet = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
      if (!ddSheet || ddSheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "找不到對應的小組暫存工作表。"
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var ddVals = ddSheet.getRange(2, 1, ddSheet.getLastRow() - 1, 3).getValues();
      var ddCount = 0;
      for (var ddi = ddVals.length - 1; ddi >= 0; ddi--) {
        var rowClsD = String(ddVals[ddi][1] || "").trim();
        var rowGrpD = String(parseInt(String(ddVals[ddi][2] || "").replace(/^'/, ""), 10) || "").trim();
        if (rowClsD === ddClass && rowGrpD === ddGrp) {
          ddSheet.deleteRow(ddi + 2);
          ddCount++;
        }
      }
      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({
        status: ddCount > 0 ? "success" : "warning",
        message: ddCount > 0
          ? ("✅ 已清除 " + ddClass + " 班 第 " + ddGrp + " 組的誤存小組暫存！")
          : ("查無 " + ddClass + " 班 第 " + ddGrp + " 組的暫存列。")
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 B4：✅ 教師儀表板一鍵將「🟡 雲端暫存」轉為正式個人成績（解救漏按交卷或塞車掉單）
    if (data.action === "promoteDraft") {
      var pClass = String(data.studentClass || "").trim();
      var pRawSeat = parseInt(String(data.studentSeat || "").replace(/^'/, ""), 10);
      var pSeat = (!isNaN(pRawSeat) && pRawSeat > 0) ? String(pRawSeat).padStart(2, '0') : String(data.studentSeat || "").replace(/^'/, "").trim();
      var pName = String(data.studentName || "").trim();

      var pDraftSheet = ss.getSheetByName("單元" + sheetId + "暫存進度");
      if (!pDraftSheet || pDraftSheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "找不到單元 " + sheetId + " 的暫存進度表或目前無資料。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var pDraftRows = pDraftSheet.getDataRange().getValues();
      var foundDraft = null;
      for (var pdi = pDraftRows.length - 1; pdi >= 1; pdi--) {
        var pdRow = pDraftRows[pdi];
        var pdCls = String(pdRow[1] || "").trim();
        var pdSeatRaw = parseInt(String(pdRow[2] || "").replace(/^'/, ""), 10);
        var pdSeat = (!isNaN(pdSeatRaw) && pdSeatRaw > 0) ? String(pdSeatRaw).padStart(2, '0') : String(pdRow[2] || "").replace(/^'/, "").trim();
        var pdName = String(pdRow[3] || "").trim();
        if (pdCls === pClass && ((pName && pdName === pName) || (!pName && pdSeat === pSeat))) {
          foundDraft = pdRow;
          break;
        }
      }

      if (!foundDraft) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          message: "查無 " + pClass + " 班 " + pSeat + " 號 " + pName + " 的雲端暫存紀錄。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var draftTs = foundDraft[0] || new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
      var draftSeatRaw = parseInt(String(foundDraft[2] || "").replace(/^'/, ""), 10);
      var finalSeat = (!isNaN(draftSeatRaw) && draftSeatRaw > 0) ? String(draftSeatRaw).padStart(2, '0') : pSeat;
      var finalName = String(foundDraft[3] || pName || "未具名").trim();
      var progressCount = Number(foundDraft[4] || 0);
      var previewScore = Number(foundDraft[5] || 0);
      var draftJsonRaw = foundDraft[6];

      var officialNameP = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
      var officialSheetP = sheetId === "4-2" ? getEndocrineRawSheet(ss, true) : ss.getSheetByName(officialNameP);
      if (!officialSheetP) {
        officialSheetP = ss.insertSheet(officialNameP);
        officialSheetP.appendRow(["時間戳記", "班級", "座號", "姓名", "組別/模式", "系統初評分數", "評分明細", "作答詳情 (JSON 原始紀錄)"]);
        formatBioSheet(officialSheetP);
      }

      var existingOfficialRow = -1;
      var isLegacyZero = false;
      if (officialSheetP.getLastRow() > 1) {
        var oCheckVals = officialSheetP.getRange(2, 2, officialSheetP.getLastRow() - 1, 7).getValues();
        for (var oci = 0; oci < oCheckVals.length; oci++) {
          var ocCls = String(oCheckVals[oci][0] || "").trim();
          var ocName = String(oCheckVals[oci][2] || "").trim();
          var ocMode = String(oCheckVals[oci][3] || "").trim();
          if (ocCls === pClass && ocMode !== "group" && finalName && ocName === finalName) {
            var ocScore = Number(oCheckVals[oci][4] || 0);
            var ocJson = String(oCheckVals[oci][6] || "").trim();
            if (ocScore === 0 && (ocMode === "個人速記" || ocJson === "{}" || ocJson === "")) {
              existingOfficialRow = oci + 2;
              isLegacyZero = true;
            } else {
              return ContentService.createTextOutput(JSON.stringify({
                status: "warning",
                message: finalName + " 同學已有正式成績紀錄，無需重複轉換！"
              })).setMimeType(ContentService.MimeType.JSON);
            }
            break;
          }
        }
      }

      var ansObjP = {};
      try {
        ansObjP = typeof draftJsonRaw === "string" ? (JSON.parse(draftJsonRaw) || {}) : (draftJsonRaw || {});
      } catch (e) {
        ansObjP = {};
      }
      var tsStrP = (draftTs instanceof Date)
        ? Utilities.formatDate(draftTs, "Asia/Taipei", "yyyy/MM/dd HH:mm:ss")
        : String(draftTs);
      ansObjP._meta = {
        firstScore: previewScore,
        firstTimestamp: tsStrP,
        latestScore: previewScore,
        latestTimestamp: tsStrP,
        submitCount: 1,
        history: [{ attempt: 1, score: previewScore, time: tsStrP }]
      };

      var pRowValues = [
        draftTs,
        pClass,
        "'" + finalSeat,
        finalName,
        "individual",
        previewScore,
        "【首交鎖定 " + previewScore + "分｜第1次】 教師自雲端暫存一鍵轉正式入帳（已完成 " + progressCount + " 關）",
        JSON.stringify(ansObjP)
      ];

      if (existingOfficialRow > 0 && isLegacyZero) {
        clearSheetFilterSafely(officialSheetP);
        officialSheetP.getRange(existingOfficialRow, 1, 1, 8).setValues([pRowValues]);
        SpreadsheetApp.flush();
      } else {
        safeAppendRow(officialSheetP, pRowValues);
      }

      safeSortSheet(officialSheetP, [
        { column: 2, ascending: true },
        { column: 3, ascending: true }
      ]);
      SpreadsheetApp.flush();

      if (sheetId === "4-1") updateNervousSummary(ss);
      if (sheetId === "4-2") updateEndocrineSummary(ss);

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        recordedScore: previewScore,
        message: "✅ 已將 " + pClass + " 班 " + finalSeat + " 號 " + finalName + " 的雲端暫存（" + previewScore + " 分）轉為正式成績並更新總表！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 B4：✅ 教師儀表板一鍵將本班「已滿關」黃卡雲端暫存批次轉為正式個人成績
    if (data.action === "promoteClassDrafts") {
      var pcClass = String(data.studentClass || "").trim();
      var defaultMinSteps = sheetId === "4-1" ? 5 : 7;
      var minSteps = Number(data.minSteps || defaultMinSteps);
      var pcDraftSheet = ss.getSheetByName("單元" + sheetId + "暫存進度");
      if (!pcDraftSheet || pcDraftSheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "warning",
          promotedCount: 0,
          message: "目前查無單元 " + sheetId + " 的雲端暫存紀錄。"
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var pcOfficialName = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
      var pcOfficialSheet = sheetId === "4-2" ? getEndocrineRawSheet(ss, true) : ss.getSheetByName(pcOfficialName);
      if (!pcOfficialSheet) {
        pcOfficialSheet = ss.insertSheet(pcOfficialName);
        pcOfficialSheet.appendRow(["時間戳記", "班級", "座號", "姓名", "組別/模式", "系統初評分數", "評分明細", "作答詳情 (JSON 原始紀錄)"]);
        formatBioSheet(pcOfficialSheet);
      }

      // 整理已存在之正式個人成績（非 0 分有效紀錄跳過，舊版 0 分列可覆蓋）
      var officialByName = {};
      if (pcOfficialSheet.getLastRow() > 1) {
        var oVals = pcOfficialSheet.getRange(2, 2, pcOfficialSheet.getLastRow() - 1, 7).getValues();
        for (var oi = 0; oi < oVals.length; oi++) {
          var oCls = String(oVals[oi][0] || "").trim();
          var oName = String(oVals[oi][2] || "").trim();
          var oMode = String(oVals[oi][3] || "").trim();
          if (oCls !== pcClass || oMode === "group" || !oName) continue;
          var oSc = Number(oVals[oi][4] || 0);
          var oJson = String(oVals[oi][6] || "").trim();
          var isZeroLegacy = (oSc === 0 && (oMode === "個人速記" || oJson === "{}" || oJson === ""));
          officialByName[oName] = { rowNum: oi + 2, isLegacyZero: isZeroLegacy };
        }
      }

      // 依 (班級, 姓名) 去重，保留進度最高且較新的暫存列
      var pcDraftRows = pcDraftSheet.getRange(2, 1, pcDraftSheet.getLastRow() - 1, 7).getValues();
      var candidates = {};
      for (var ci = 0; ci < pcDraftRows.length; ci++) {
        var cr = pcDraftRows[ci];
        if (String(cr[1] || "").trim() !== pcClass) continue;
        var cProg = Number(cr[4] || 0);
        if (cProg < minSteps) continue;
        var cName = String(cr[3] || "").trim();
        if (!cName) continue;
        var cTime = (cr[0] instanceof Date) ? cr[0].getTime() : (Date.parse(String(cr[0]).replace("上午", "AM ").replace("下午", "PM ")) || ci);
        var prevCand = candidates[cName];
        if (!prevCand || cProg > prevCand.progressCount || (cProg === prevCand.progressCount && cTime >= prevCand.timeMs)) {
          candidates[cName] = {
            row: cr,
            progressCount: cProg,
            timeMs: cTime
          };
        }
      }

      var promotedNames = [];
      var skippedCount = 0;
      var newRowsToAppend = [];

      Object.keys(candidates).forEach(function(cName) {
        var existingOff = officialByName[cName];
        if (existingOff && !existingOff.isLegacyZero) {
          skippedCount++;
          return;
        }
        var dRow = candidates[cName].row;
        var dTs = dRow[0] || new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
        var dSeatRaw = parseInt(String(dRow[2] || "").replace(/^'/, ""), 10);
        var dSeat = (!isNaN(dSeatRaw) && dSeatRaw > 0) ? String(dSeatRaw).padStart(2, '0') : String(dRow[2] || "").replace(/^'/, "").trim();
        var dProg = Number(dRow[4] || 0);
        var dScore = Number(dRow[5] || 0);
        var dAnsObj = {};
        try {
          dAnsObj = typeof dRow[6] === "string" ? (JSON.parse(dRow[6]) || {}) : (dRow[6] || {});
        } catch (e) {
          dAnsObj = {};
        }
        var dTsStr = (dTs instanceof Date)
          ? Utilities.formatDate(dTs, "Asia/Taipei", "yyyy/MM/dd HH:mm:ss")
          : String(dTs);
        dAnsObj._meta = {
          firstScore: dScore,
          firstTimestamp: dTsStr,
          latestScore: dScore,
          latestTimestamp: dTsStr,
          submitCount: 1,
          history: [{ attempt: 1, score: dScore, time: dTsStr }]
        };

        var rowVals = [
          dTs,
          pcClass,
          "'" + dSeat,
          cName,
          "individual",
          dScore,
          "【首交鎖定 " + dScore + "分｜第1次】 教師批次將滿關雲端暫存轉正式入帳（已完成 " + dProg + " 關）",
          JSON.stringify(dAnsObj)
        ];

        if (existingOff && existingOff.isLegacyZero) {
          clearSheetFilterSafely(pcOfficialSheet);
          pcOfficialSheet.getRange(existingOff.rowNum, 1, 1, 8).setValues([rowVals]);
        } else {
          newRowsToAppend.push(rowVals);
        }
        promotedNames.push(dSeat + " " + cName + "(" + dScore + "分)");
      });

      if (newRowsToAppend.length > 0) {
        safeAppendRows(pcOfficialSheet, newRowsToAppend);
      }

      if (promotedNames.length > 0) {
        safeSortSheet(pcOfficialSheet, [
          { column: 2, ascending: true },
          { column: 3, ascending: true }
        ]);
        SpreadsheetApp.flush();
      }

      if (promotedNames.length > 0 && sheetId === "4-1") updateNervousSummary(ss);
      if (promotedNames.length > 0 && sheetId === "4-2") updateEndocrineSummary(ss);

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        promotedCount: promotedNames.length,
        promotedNames: promotedNames,
        skippedCount: skippedCount,
        message: promotedNames.length > 0
          ? ("✅ 已成功將 " + pcClass + " 班 " + promotedNames.length + " 位滿關暫存轉為正式成績！" + (skippedCount > 0 ? "（另有 " + skippedCount + " 位已有正式成績已略過）" : ""))
          : ("ℹ️ " + pcClass + " 班目前沒有待轉正的滿關暫存（門檻：" + minSteps + " 關）。")
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 模式 C：學生送出作答 或 教師手動補登成績
    var sheetName = sheetId === "4-1" ? nervousSheetName("作答紀錄") : "單元" + sheetId + "作答紀錄";
    var sheet = sheetId === "4-2" ? getEndocrineRawSheet(ss, true) : ss.getSheetByName(sheetName);
    var isNewSheet = false;

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      isNewSheet = true;
    }

    if (isNewSheet || sheet.getLastRow() === 0) {
      sheet.appendRow([
        "時間戳記", 
        "班級", 
        "座號", 
        "姓名", 
        "組別/模式", 
        "系統初評分數", 
        "評分明細", 
        "作答詳情 (JSON 原始紀錄)"
      ]);
      formatBioSheet(sheet);
    }

    var rawSeatNum = parseInt(data.studentSeat || data.seatOrGroup || "", 10);
    var targetSeat = (!isNaN(rawSeatNum) && rawSeatNum > 0) 
      ? String(rawSeatNum).padStart(2, '0') 
      : String(data.studentSeat || data.seatOrGroup || "").padStart(2, '0');
    var targetClass = String(data.studentClass || data.class || "").trim();
    var targetName = String(data.studentName || data.nameOrMembers || "").trim();
    var existingRowIndex = -1;

    // 🔍 試算表嚴格保全機制 (絕對保護每位學生，絕不被他人覆蓋)：
    // 1. 若為「教師手動補登」：以座號為準進行補登或更新
    // 2. 若為「學生自主繳交」：
    //    - 僅當「同班級 且 同姓名」時才視為該學生本人重交/修改座號，原地更新該列；
    //    - 若該座號已存在其他人（姓名不同）：【絕對不可覆蓋他人】，直接新增一列 (appendRow)！
    //    確保兩位同學的姓名、作答與分數 100% 完整留存於試算表，供教師親自憑姓名核對！
    var isManualGrade = (data.studentGroup === "教師手動補登" || (data.answers && data.answers.manual));

    // 🔒 檢查老師是否已開啟【下課暫停收卷】鎖定（教師手動補登不受限制）
    if (!isManualGrade && isClassSubmissionLocked(sheetId, targetClass)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "locked",
        message: "🔒 目前老師已暫停【" + targetClass + " 班】收卷（防下課偷抄鎖定中），請待上課老師開放後再送出！"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (sheet.getLastRow() > 1) {
      var existingData = sheet.getRange(2, 2, sheet.getLastRow() - 1, 4).getValues(); // 班級(欄2), 座號(欄3), 姓名(欄4), 組別/模式(欄5)
      var isGroupPost = (data.mode === "group");
      var incomingGroupMembers = isGroupPost ? nervousMembers(data.nameOrMembers || data.studentName || "") : [];
      var targetGroupClean = String(parseInt(targetSeat, 10) || targetSeat).trim();

      if (isGroupPost && incomingGroupMembers.length > 0) {
        for (var rg = 0; rg < existingData.length; rg++) {
          var gClsCheck = String(existingData[rg][0]).trim();
          var gModeCheck = String(existingData[rg][3] || "").trim();
          if (gClsCheck !== targetClass || gModeCheck !== "group") continue;
          var gNumCheck = String(parseInt(String(existingData[rg][1] || "").replace(/^'/, ""), 10) || "").trim();
          var gMemCheck = nervousMembers(existingData[rg][2] || "");

          if (gNumCheck && gNumCheck !== targetGroupClean) {
            var overlap42 = incomingGroupMembers.filter(function(m) { return gMemCheck.indexOf(m) !== -1; });
            if (overlap42.length > 0) {
              return ContentService.createTextOutput(JSON.stringify({
                status: "member_in_other_group",
                existingGroup: gNumCheck,
                existingMembers: gMemCheck,
                overlapSeats: overlap42,
                message: "⚠️ 系統偵測到座號【" + overlap42.join("、") + " 號】目前已經登記在【" + targetClass + " 班 第 " + gNumCheck + " 組】（組員：" + gMemCheck.join("、") + "）！請切回第 " + gNumCheck + " 組，或請老師於儀表板先搬移／刪除誤交紀錄。"
              })).setMimeType(ContentService.MimeType.JSON);
            }
          } else if (gNumCheck === targetGroupClean && gMemCheck.length > 0 && JSON.stringify(gMemCheck) !== JSON.stringify(incomingGroupMembers)) {
            return ContentService.createTextOutput(JSON.stringify({
              status: "warning",
              message: "🚫 " + targetClass + " 班 第 " + targetGroupClean + " 組目前已被【" + gMemCheck.join("、") + " 號】登記！請確認是否選錯組別，若對方誤佔您組位置，請通知老師從儀表板點開第 " + targetGroupClean + " 組一鍵搬移或刪除即可釋放名額！"
            })).setMimeType(ContentService.MimeType.JSON);
          }
        }
      }

      for (var r = 0; r < existingData.length; r++) {
        var rowClass = String(existingData[r][0]).trim();
        var rowSeatNum = parseInt(String(existingData[r][1]).trim().replace(/^'/, ""), 10);
        var rowSeatStr = (!isNaN(rowSeatNum) && rowSeatNum > 0) ? String(rowSeatNum).padStart(2, '0') : String(existingData[r][1]).trim();
        var rowName = String(existingData[r][2] || "").trim();
        var rowMode = String(existingData[r][3] || "").trim();

        if (rowClass === targetClass) {
          if (sheetId === "4-1") {
            if (targetName && rowName === targetName && rowSeatStr === targetSeat) {
              existingRowIndex = r + 2;
              break;
            }
          } else if (isGroupPost) {
            if (rowMode === "group" && rowSeatStr === targetSeat) {
              existingRowIndex = r + 2;
              break;
            }
          } else if (isManualGrade) {
            // 教師補登依座號更新（跳過小組列）
            if (rowMode !== "group" && rowSeatStr === targetSeat) {
              existingRowIndex = r + 2;
              break;
            }
          } else {
            // 學生自主繳交：必須「姓名完全相同且非小組列」才視為本人更新覆蓋！
            if (rowMode !== "group" && targetName && rowName === targetName) {
              existingRowIndex = r + 2;
              break;
            }
          }
        }
      }
    }

    var nowTs = data.timestamp || new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
    var incomingScore = typeof data.score === 'number' ? data.score : (Number(data.score) || 0);
    var baseBreakdown = Array.isArray(data.scoreBreakdown) ? data.scoreBreakdown.join("； ") : (data.scoreBreakdown || (data.essay ? "素養簡答: " + data.essay : "正常作答"));
    var ansObj = {};
    try {
      ansObj = typeof data.answers === 'object' ? JSON.parse(JSON.stringify(data.answers)) : (typeof data.detailData === 'object' ? JSON.parse(JSON.stringify(data.detailData)) : JSON.parse(data.answers || "{}"));
    } catch (e) {
      ansObj = {};
    }

    var isDualTrack = Boolean(data.dualTrack) && !isManualGrade && (data.mode !== "group");
    var mergedFromCloud = false;
    var mergedPreservedCount = 0;
    var cleanMergedAnswers = null;

    // 🛡️ 正式交卷 / 訂正重交同步啟用「空白不覆蓋」非破壞合併（4-1 與 4-2 雙單元通用）
    if (!isManualGrade && data.mode !== "group" && (sheetId === "4-1" || sheetId === "4-2")) {
      var priorDraftObj = loadPriorCloudDraftForStudent(ss, sheetId, targetClass, targetName);
      var priorOfficialObj = {};
      if (existingRowIndex > 0) {
        try {
          var rawPrevOff = sheet.getRange(existingRowIndex, 8).getValue();
          var parsedPrevOff = typeof rawPrevOff === "string" ? (JSON.parse(rawPrevOff) || {}) : (rawPrevOff || {});
          if (parsedPrevOff && typeof parsedPrevOff === "object") {
            priorOfficialObj = JSON.parse(JSON.stringify(parsedPrevOff));
            delete priorOfficialObj._meta;
          }
        } catch (e) {
          priorOfficialObj = {};
        }
      }
      var priorCombined = mergeIndividualDraftData(priorDraftObj, priorOfficialObj);
      var submitMergeRes = mergeIndividualDraftDataWithStats(priorCombined, ansObj);
      mergedPreservedCount = submitMergeRes.preservedCount;
      if (mergedPreservedCount > 0) {
        ansObj = submitMergeRes.merged;
        if (targetClass) ansObj.class = targetClass;
        if (targetSeat) ansObj.seat = targetSeat;
        if (targetName) ansObj.name = targetName;
        mergedFromCloud = true;
        cleanMergedAnswers = JSON.parse(JSON.stringify(ansObj));
        delete cleanMergedAnswers._meta;

        if (sheetId === "4-2") {
          var s42Merged = computeEndocrineIndividualDraftStats(ansObj);
          incomingScore = s42Merged.previewScore;
          baseBreakdown = (s42Merged.breakdownList && s42Merged.breakdownList.length)
            ? s42Merged.breakdownList.join("； ")
            : baseBreakdown;
        } else if (sheetId === "4-1") {
          var s41Merged = computeNervousIndividualDraftStats(ansObj);
          incomingScore = s41Merged.previewScore;
          baseBreakdown = (s41Merged.breakdownList && s41Merged.breakdownList.length)
            ? s41Merged.breakdownList.join("； ")
            : baseBreakdown;
        }
      }
    }

    var finalStoredScore = incomingScore;
    var finalBreakdown = baseBreakdown;
    var responseExtra = {
      isRevision: false,
      firstScore: incomingScore,
      latestScore: incomingScore,
      submitCount: 1
    };

    if (isDualTrack) {
      var isLegacyZeroDraftRow = false;
      if (existingRowIndex > 0) {
        var checkGroup = String(sheet.getRange(existingRowIndex, 5).getValue() || "").trim();
        var checkScore = Number(sheet.getRange(existingRowIndex, 6).getValue() || 0);
        var checkJson = String(sheet.getRange(existingRowIndex, 8).getValue() || "").trim();
        if (checkScore === 0 && (checkGroup === "個人速記" || checkJson === "{}" || checkJson === "")) {
          isLegacyZeroDraftRow = true;
        }
      }

      if (existingRowIndex > 0 && !isLegacyZeroDraftRow) {
        // 🔒 雙軌首交鎖分：保留首次正式分數不給洗白，同時紀錄訂正後最新分數與完整歷程！
        var prevScoreVal = Number(sheet.getRange(existingRowIndex, 6).getValue() || 0);
        var prevJsonRaw = sheet.getRange(existingRowIndex, 8).getValue();
        var prevMeta = null;
        try {
          var prevParsed = typeof prevJsonRaw === "string" ? JSON.parse(prevJsonRaw) : prevJsonRaw;
          if (prevParsed && prevParsed._meta) prevMeta = prevParsed._meta;
        } catch (e) {}

        var lockedFirstScore = (prevMeta && typeof prevMeta.firstScore === "number") ? prevMeta.firstScore : prevScoreVal;
        var lockedFirstTime = (prevMeta && prevMeta.firstTimestamp) ? prevMeta.firstTimestamp : String(sheet.getRange(existingRowIndex, 1).getValue() || nowTs);
        var prevHistory = (prevMeta && Array.isArray(prevMeta.history)) ? prevMeta.history : [{ attempt: 1, score: lockedFirstScore, time: lockedFirstTime }];
        var nextCount = (prevMeta && prevMeta.submitCount ? prevMeta.submitCount : 1) + 1;
        prevHistory.push({ attempt: nextCount, score: incomingScore, time: nowTs });

        finalStoredScore = lockedFirstScore; // 試算表 F 欄預設鎖定首次正式分數
        finalBreakdown = "【首交鎖定 " + lockedFirstScore + "分｜訂正後 " + incomingScore + "分｜第" + nextCount + "次】 " + baseBreakdown;
        if (sheetId === "4-2") {
          var histMax42 = prevHistory.reduce(function(mx, h) {
            var hs = Number(h && h.score);
            return Number.isFinite(hs) && hs > mx ? hs : mx;
          }, 0);
          var highestScore42 = Math.max(prevScoreVal, lockedFirstScore, incomingScore, histMax42);
          finalStoredScore = highestScore42;
          finalBreakdown = "【採計最高 " + highestScore42 + "分｜首交 " + lockedFirstScore + "分｜本次 " + incomingScore + "分｜第" + nextCount + "次】 " + baseBreakdown;
        }
        ansObj._meta = {
          firstScore: lockedFirstScore,
          firstTimestamp: lockedFirstTime,
          latestScore: incomingScore,
          latestTimestamp: nowTs,
          submitCount: nextCount,
          history: prevHistory
        };

        responseExtra = {
          isRevision: true,
          firstScore: lockedFirstScore,
          latestScore: incomingScore,
          submitCount: nextCount
        };
      } else {
        // 首次正式交卷：立即鎖定首交原分
        finalStoredScore = incomingScore;
        finalBreakdown = "【首交鎖定 " + incomingScore + "分｜第1次】 " + baseBreakdown;
        ansObj._meta = {
          firstScore: incomingScore,
          firstTimestamp: nowTs,
          latestScore: incomingScore,
          latestTimestamp: nowTs,
          submitCount: 1,
          history: [{ attempt: 1, score: incomingScore, time: nowTs }]
        };
      }
    }

    var rowValues = [
      nowTs,
      targetClass,
      "'" + targetSeat,
      targetName || "未具名",
      data.studentGroup || data.mode || "個人速記",
      finalStoredScore,
      finalBreakdown,
      JSON.stringify(ansObj)
    ];

    if (sheetId === "4-1" && !isDualTrack && existingRowIndex > 0 && !isManualGrade && Number(sheet.getRange(existingRowIndex, 6).getValue()) >= rowValues[5]) {
      return nervousResult({ status: "success", message: "已保留原有最高分。", recordedScore: Number(sheet.getRange(existingRowIndex, 6).getValue()) });
    }

    if (existingRowIndex > 0) {
      // 原地覆蓋更新同一位同學的作答紀錄（雙軌模式下 F 欄永遠保持首次鎖定分數）
      clearSheetFilterSafely(sheet);
      sheet.getRange(existingRowIndex, 1, 1, 8).setValues([rowValues]);
      SpreadsheetApp.flush();
    } else {
      // 全新提交或不同姓名防覆蓋安全追加（先清除 basicFilter 避免靜默漏寫）
      safeAppendRow(sheet, rowValues);
    }

    // 自然排序（依班級、座號升冪排序）
    safeSortSheet(sheet, [
      { column: 2, ascending: true },
      { column: 3, ascending: true }
    ]);
    SpreadsheetApp.flush();

    if (sheetId === "4-1") updateNervousSummary(ss);
    if (sheetId === "4-2") updateEndocrineSummary(ss);
    var resMsg = responseExtra.isRevision
      ? ("✅ 訂正已紀錄！系統已永久保留您的首次正式成績（" + responseExtra.firstScore + " 分），並同步紀錄本次訂正成績（" + responseExtra.latestScore + " 分，第 " + responseExtra.submitCount + " 次）。")
      : (existingRowIndex > 0 ? "已更新此同學之最新繳交紀錄！" : "🎉 首次正式交卷成功！成績（" + finalStoredScore + " 分）已登錄鎖定至試算表！");
    if (mergedFromCloud) {
      resMsg += "（☁️ 系統已自動合併您先前填寫的 " + mergedPreservedCount + " 個欄位並以完整作答計分！）";
    }

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: resMsg,
      recordedScore: finalStoredScore,
      isRevision: responseExtra.isRevision,
      firstScore: responseExtra.firstScore,
      latestScore: responseExtra.latestScore,
      submitCount: responseExtra.submitCount,
      mergedFromCloud: mergedFromCloud,
      preservedCount: mergedPreservedCount,
      mergedAnswers: cleanMergedAnswers
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: error.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (groupLock && groupLock.hasLock()) {
      try {
        SpreadsheetApp.flush();
      } finally {
        groupLock.releaseLock();
      }
    }
  }
}

/**
 * ==========================================================================
 * 🎨 試算表美化核心邏輯 (科技藍調 / 斑馬交替色彩 / 精準欄寬 / 凍結置中)
 * ==========================================================================
 */
function formatBioSheet(sheet) {
  if (!sheet) return;

  var lastRow = Math.max(sheet.getLastRow(), 2);
  var lastCol = 8;

  // 1. 凍結首列與表頭高度
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 38);

  // 2. 表頭文字與顏色 (科技深海藍 #1E3A8A)
  var headerRange = sheet.getRange(1, 1, 1, lastCol);
  headerRange
    .setBackground("#1E3A8A")
    .setFontColor("#FFFFFF")
    .setFontWeight("bold")
    .setFontSize(11)
    .setVerticalAlignment("middle")
    .setHorizontalAlignment("center");

  // 3. 欄位最佳化寬度
  sheet.setColumnWidth(1, 165); // 時間戳記
  sheet.setColumnWidth(2, 75);  // 班級
  sheet.setColumnWidth(3, 65);  // 座號
  sheet.setColumnWidth(4, 95);  // 姓名
  sheet.setColumnWidth(5, 115); // 組別/模式
  sheet.setColumnWidth(6, 115); // 初評分數
  sheet.setColumnWidth(7, 360); // 評分明細
  sheet.setColumnWidth(8, 160); // 作答詳情 (JSON)

  // 4. 資料列排版與垂直置中
  if (lastRow > 1) {
    var dataRange = sheet.getRange(2, 1, lastRow - 1, lastCol);
    dataRange.setVerticalAlignment("middle").setFontSize(10);

    sheet.getRange(2, 1, lastRow - 1, 1).setHorizontalAlignment("center"); // 時間
    sheet.getRange(2, 2, lastRow - 1, 1).setHorizontalAlignment("center"); // 班級
    sheet.getRange(2, 3, lastRow - 1, 1).setHorizontalAlignment("center").setNumberFormat("@"); // 座號補零純文字
    sheet.getRange(2, 4, lastRow - 1, 1).setHorizontalAlignment("center").setFontWeight("bold"); // 姓名
    sheet.getRange(2, 5, lastRow - 1, 1).setHorizontalAlignment("center"); // 組別
    sheet.getRange(2, 6, lastRow - 1, 1).setHorizontalAlignment("center").setFontWeight("bold"); // 分數
    sheet.getRange(2, 7, lastRow - 1, 1).setHorizontalAlignment("left");   // 明細
    sheet.getRange(2, 8, lastRow - 1, 1).setHorizontalAlignment("left");   // 作答詳情

    // 資料列高
    for (var r = 2; r <= Math.min(lastRow, 50); r++) {
      sheet.setRowHeight(r, 30);
    }
  }

  // 5. 套用斑馬條紋交替色彩 (白底 / 冰川淺藍 #F0F9FF)
  try {
    var bandings = sheet.getBandings();
    for (var b = 0; b < bandings.length; b++) {
      bandings[b].remove();
    }
    var fullRange = sheet.getRange(1, 1, Math.max(lastRow, 50), lastCol);
    fullRange.applyRowBanding()
      .setHeaderRowColor("#1E3A8A")
      .setFirstRowColor("#FFFFFF")
      .setSecondRowColor("#F0F9FF");
  } catch (bandErr) {}
}

/**
 * 美化出缺席紀錄表
 */
function formatAttendanceSheet(sheet) {
  if (!sheet) return;
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 38);
  var header = sheet.getRange(1, 1, 1, 7);
  header.setBackground("#0284C7").setFontColor("#FFFFFF").setFontWeight("bold").setVerticalAlignment("middle").setHorizontalAlignment("center");
  sheet.setColumnWidth(1, 165);
  sheet.setColumnWidth(2, 75);
  sheet.setColumnWidth(3, 85);
  sheet.setColumnWidth(4, 110);
  sheet.setColumnWidth(5, 180);
  sheet.setColumnWidth(6, 220);
  sheet.setColumnWidth(7, 150);
}

/**
 * ==========================================================================
 * 🚀 一鍵美化全試算表所有單元工作表 (點擊上方選單即可自動執行！)
 * ==========================================================================
 */
function formatAllSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var count = 0;

  for (var i = 0; i < sheets.length; i++) {
    var s = sheets[i];
    var name = s.getName();
    if (/^單元4-[12]作答紀錄(?:$|｜)/.test(name) && s.getRange("A1").getValue() === "最近留存繳交時間") {
      formatNervousSummary(s);
      count++;
    } else if (name.indexOf("作答紀錄") !== -1) {
      if (s.getLastRow() > 2) {
        try {
          s.getRange(2, 1, s.getLastRow() - 1, 8).sort([
            { column: 2, ascending: true },
            { column: 3, ascending: true }
          ]);
        } catch(e) {}
      }
      formatBioSheet(s);
      count++;
    } else if (name === "出缺席紀錄") {
      formatAttendanceSheet(s);
    }
  }

  try {
    SpreadsheetApp.getActiveSpreadsheet().toast("已成功套用生物科技藍調美化 " + count + " 個作答紀錄表！", "✨ 美化完成", 5);
  } catch(e) {}
}

/**
 * ==========================================================================
 * 🧹 一鍵清除與修復全試算表重複錯位紀錄 (Google Sheets 專用管理維護工具)
 * 自動掃描所有「單元X作答紀錄」工作表：
 * 1. 僅清理「同班級同姓名」的重複洗板歷史舊稿，保留最新/最高成績
 * 2. 嚴格保全：若有多位不同學生誤劃同座號，絕對 100% 完整保留各自列，供教師核對姓名
 * 3. 依班級、座號 ('01~'35) 自動美化與排序！
 * ==========================================================================
 */
function cleanAllSheetsDuplicates() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var totalCleanedCount = 0;
  var sheetsFixedCount = 0;

  for (var i = 0; i < sheets.length; i++) {
    var s = sheets[i];
    var name = s.getName();
    if (!/^單元4-[12](?:個人原始|小組原始|原始|小組)?作答紀錄(?:$|｜)/.test(name) && name.indexOf("作答紀錄") !== -1 && s.getLastRow() > 1) {
      var lastRow = s.getLastRow();
      var dataRange = s.getRange(2, 1, lastRow - 1, 8);
      var rawRows = dataRange.getValues();

      if (rawRows.length === 0) continue;

      var parsedRecords = [];
      for (var rIdx = 0; rIdx < rawRows.length; rIdx++) {
        var r = rawRows[rIdx];
        var cls = String(r[1] || "").trim();
        var rawSeatNum = parseInt(r[2], 10);
        var seatStr = (!isNaN(rawSeatNum) && rawSeatNum > 0) ? String(rawSeatNum).padStart(2, '0') : String(r[2] || "").trim();
        var studentName = String(r[3] || "").trim();

        // 檢查答案 JSON 中是否有修正後的座號
        try {
          var ansObj = typeof r[7] === 'string' ? JSON.parse(r[7]) : r[7];
          if (ansObj && ansObj.studentSeat) {
            var innerSeatNum = parseInt(ansObj.studentSeat, 10);
            if (!isNaN(innerSeatNum) && innerSeatNum > 0 && innerSeatNum <= 35) {
              seatStr = String(innerSeatNum).padStart(2, '0');
            }
          }
        } catch (e) {}

        var timeMs = 0;
        if (r[0]) {
          timeMs = Date.parse(r[0]) || 0;
          if (timeMs === 0) {
            var cleanedTimeStr = String(r[0]).replace('上午', 'AM ').replace('下午', 'PM ');
            timeMs = Date.parse(cleanedTimeStr) || 0;
          }
        }

        parsedRecords.push({
          raw: r,
          cls: cls,
          seat: seatStr,
          name: studentName,
          timeMs: timeMs || rIdx
        });
      }

      // 依時間舊到新排序
      parsedRecords.sort(function(a, b) { return a.timeMs - b.timeMs; });

      // 🛡️ 安全去重核心：只清理同班級「同一姓名」的多次提交舊列，絕不刪除任何不同姓名的學生！
      var studentLatest = {};
      parsedRecords.forEach(function(rec) {
        if (rec.name) {
          studentLatest[rec.cls + '_' + rec.name] = rec;
        } else {
          studentLatest['anon_' + rec.cls + '_' + rec.seat + '_' + rec.timeMs] = rec;
        }
      });

      // 輸出排序後乾淨資料 (同座號有不同學生時，並列呈現供教師判別)
      var cleanList = Object.keys(studentLatest).map(function(k) { return studentLatest[k]; });
      cleanList.sort(function(a, b) {
        if (a.cls !== b.cls) return a.cls.localeCompare(b.cls);
        var sa = parseInt(a.seat, 10);
        var sb = parseInt(b.seat, 10);
        if (sa !== sb) return sa - sb;
        return a.timeMs - b.timeMs;
      });

      var rowsDiff = rawRows.length - cleanList.length;
      if (rowsDiff > 0 || cleanList.length > 0) {
        s.getRange(2, 1, lastRow - 1, 8).clearContent();

        var newValues = cleanList.map(function(item) {
          var rowCopy = item.raw.slice();
          rowCopy[2] = "'" + item.seat; // 保留 '01 前導 0
          return rowCopy;
        });

        if (newValues.length > 0) {
          s.getRange(2, 1, newValues.length, 8).setValues(newValues);
        }

        formatBioSheet(s);
        if (rowsDiff > 0) {
          totalCleanedCount += rowsDiff;
          sheetsFixedCount++;
        }
      }
    }
  }

  try {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      "已完成全試算表深度去重檢核！共修復清理 " + totalCleanedCount + " 筆重複歷史紀錄，涵蓋 " + sheetsFixedCount + " 個工作表。",
      "🧹 清理與修復成功",
      8
    );
  } catch (e) {}
}

/**
 * 試算表開啟時自動掛載自訂選單
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🧬 生物學習單工具')
    .addItem('✨ 一鍵美化所有工作表 (套用科技藍調樣式)', 'formatAllSheets')
    .addItem('📊 更新單元 4-1 作答紀錄', 'refreshNervousSummary')
    .addItem('📊 更新單元 4-2 作答紀錄', 'refreshEndocrineSummary')
    .addItem('📅 切換 4-1 作答梯次', 'switchNervousCohort')
    .addSeparator()
    .addItem('🧹 智能清理重複繳交紀錄 (保留同名最高分，絕不覆蓋不同學生)', 'cleanAllSheetsDuplicates')
    .addToUi();
}


function nervousCohort() {
  return PropertiesService.getScriptProperties().getProperty("NERVOUS_4_1_COHORT") || "";
}

function nervousAttendanceId() {
  const cohort = nervousCohort();
  return cohort ? "4-1｜" + cohort : "4-1";
}

function nervousSheetName(kind) {
  const cohort = nervousCohort();
  return "單元4-1" + (kind === "小組作答紀錄" ? "小組原始作答紀錄" : "個人原始作答紀錄") + (cohort ? "｜" + cohort : "");
}

function nervousTeacherName() {
  const cohort = nervousCohort();
  return "單元4-1作答紀錄" + (cohort ? "｜" + cohort : "");
}

function readNervousRecords(ss, group) {
  const sheet = ss.getSheetByName(nervousSheetName(group ? "小組作答紀錄" : "作答紀錄"));
  if (sheet) return sheet;
  const cohort = nervousCohort();
  const legacy = ss.getSheetByName(group ? "單元4-1小組作答紀錄" + (cohort ? "｜" + cohort : "") : nervousTeacherName());
  return legacy && legacy.getRange("A1").getValue() === "時間戳記" ? legacy : null;
}

function prepareNervousSheets(ss) {
  for (const group of [false, true]) {
    const raw = readNervousRecords(ss, group);
    const target = nervousSheetName(group ? "小組作答紀錄" : "作答紀錄");
    if (raw && raw.getName() !== target) raw.setName(target);
  }
  const cohort = nervousCohort();
  const legacySummary = ss.getSheetByName("4-1 成績總覽" + (cohort ? "｜" + cohort : ""));
  if (legacySummary && !ss.getSheetByName(nervousTeacherName())) legacySummary.setName(nervousTeacherName());
}

function switchNervousCohort() {
  const ui = SpreadsheetApp.getUi();
  const reply = ui.prompt("切換 4-1 作答梯次",
    "目前：" + (nervousCohort() || "原有梯次") + "。請輸入三位數學年度（例如 116）。留白可回到原有梯次。",
    ui.ButtonSet.OK_CANCEL);
  if (reply.getSelectedButton() !== ui.Button.OK) return;
  const cohort = reply.getResponseText().trim();
  if (cohort && !/^\d{3}$/.test(cohort)) {
    ui.alert("請輸入三位數學年度。");
    return;
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    PropertiesService.getScriptProperties().setProperty("NERVOUS_4_1_COHORT", cohort);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    updateNervousSummary(ss);
    SpreadsheetApp.flush();
    ss.toast("目前梯次：" + (cohort || "原有梯次"), "4-1 作答梯次");
  } finally {
    lock.releaseLock();
  }
}

function nervousResult(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function nervousRows(sheet) {
  return sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues() : [];
}

function nervousDetail(raw) {
  if (raw && typeof raw === "object") return raw;
  try { return JSON.parse(raw || "{}") || {}; } catch (error) { return {}; }
}

function nervousSeat(raw) {
  const seat = String(raw || "").trim().replace(/^'/, "");
  return /^\d{1,2}$/.test(seat) && Number(seat) >= 1 && Number(seat) <= 35
    ? seat.padStart(2, "0") : "";
}

function nervousMembers(raw) {
  return Array.from(new Set((Array.isArray(raw) ? raw : String(raw || "").split(/[,，、\s]+/))
    .map(nervousSeat).filter(Boolean))).sort();
}

function parseRowMembers(colD, detailObj) {
  const fromCol = nervousMembers(colD);
  return fromCol.length ? fromCol : nervousMembers(detailObj && detailObj.members);
}

function nervousGroupTasks(detail) {
  const traffic = detail.traffic || {};
  const tasks = {};
  function add(id, source, fields, assignee) {
    const answers = {};
    fields.forEach(field => {
      const value = source[field];
      if (typeof value === "string" && value.trim()) answers[field] = value.trim();
      else if (Array.isArray(value) && value.length && value.every(item => typeof item === "string")) {
        answers[field] = Array.from(new Set(value)).sort();
      }
    });
    if (!Object.keys(answers).length) return;
    const seat = nervousSeat(assignee);
    tasks[id] = { answers, seat, complete: Object.keys(answers).length === fields.length };
  }
  ["A","B","C","D"].forEach(id => {
    const center = (detail.centers || {})[id] || {};
    add(id, center, ["name","func","case"], center.assignee);
  });
  const first = detail.compare1 || {};
  const second = detail.compare2 || {};
  add("比較表一", first, ["con_center","ref_center","con_path","ref_path","con_time","ref_time","con_sign","ref_sign"], first.assignee);
  add("比較表二", second, ["pull_center","pull_order","pain_center","pain_order"], second.assignee);
  add("安全車距", traffic, ["t1_dist_calc","t1_dist_reason"], traffic.t1_assignee);
  add("酒駕分析", traffic, ["t2_alcohol"], traffic.t2_assignee);
  add("行動承諾", traffic, ["group_traffic_essay"]);
  return tasks;
}

function isValidNervousClass(value) {
  return /^(70[1-9]|710|7[甲乙丙])$/.test(String(value || "").trim());
}

function getEndocrineGroupMissingInfo(detail, members) {
  if (detail && detail.manual === true) {
    return { complete: true, missingTasks: [], unclaimedMembers: [] };
  }
  const d = detail || {};
  const missingTasks = [];
  const claimedSet = new Set();

  function trackAssignee(val) {
    const s = nervousSeat(val);
    if (s) claimedSet.add(s);
    return s;
  }

  const glands = d.glands || {};
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const item = glands[g] || {};
    const hasName = String(item.name || "").trim() !== "";
    const hasHormone = String(item.hormone || "").trim() !== "";
    const hasDisease = String(item.disease || "").trim() !== "";
    const seat = trackAssignee(item.assignee);
    if (!hasName && !hasHormone && !hasDisease) missingTasks.push("任務一-腺體" + g + "(未填)");
    else if (!hasName || !hasHormone) missingTasks.push("任務一-腺體" + g + "(有漏格)");
    else if (!seat) missingTasks.push("任務一-腺體" + g + "(未選認領組員)");
  });

  const enz = d.compareEnzyme || {};
  const enzFields = ["same", "enz_duct", "hor_duct", "enz_transport", "hor_transport", "enz_func", "hor_func"];
  const enzFilled = enzFields.filter(f => String(enz[f] || "").trim() !== "").length;
  const enzSeat = trackAssignee(enz.assignee);
  if (enzFilled === 0) missingTasks.push("任務二-酵素vs激素表(未填)");
  else if (enzFilled < enzFields.length) missingTasks.push("任務二-酵素vs激素表(有漏格)");
  else if (!enzSeat) missingTasks.push("任務二-酵素vs激素表(未選認領組員)");

  const cmp = d.compareNervous || d.compare || {};
  const cmpFields = ["trans_endo", "trans_nerv", "speed_endo", "speed_nerv", "scope_endo", "scope_nerv", "time_endo", "time_nerv"];
  const cmpFilled = cmpFields.filter(f => String(cmp[f] || "").trim() !== "").length;
  const cmpSeat = trackAssignee(cmp.assignee);
  if (cmpFilled === 0) missingTasks.push("任務二-內分泌vs神經表(未填)");
  else if (cmpFilled < cmpFields.length) missingTasks.push("任務二-內分泌vs神經表(有漏格)");
  else if (!cmpSeat) missingTasks.push("任務二-內分泌vs神經表(未選認領組員)");

  const movies = d.movies || {};
  const mChecks = [
    { label: "任務三-M1侏儒症", fields: ["m1_disease", "m1_cause", "m1_reason"], assignee: "m1_assignee" },
    { label: "任務三-M2甲狀腺", fields: ["m2_symptoms", "m2_diff"], assignee: "m2_assignee" },
    { label: "任務三-M3副甲狀腺", fields: ["m3_symptom", "m3_calcium_reason"], assignee: "m3_assignee" },
    { label: "任務三-M4腎上腺", fields: ["m4_hormone", "m4_location", "m4_responses"], assignee: "m4_assignee" },
    { label: "任務三-M5糖尿病", fields: ["m5_disease", "m5_reason"], assignee: "m5_assignee" },
    { label: "任務三-M6胰島素", fields: ["m6_reason_select", "m6_drug"], assignee: "m6_assignee" }
  ];
  mChecks.forEach(m => {
    const filled = m.fields.filter(f => {
      const v = movies[f];
      return Array.isArray(v) ? v.length > 0 : String(v || "").trim() !== "";
    }).length;
    const seat = trackAssignee(movies[m.assignee]);
    if (filled === 0) missingTasks.push(m.label + "(未填)");
    else if (filled < m.fields.length) missingTasks.push(m.label + "(有漏格)");
    else if (!seat) missingTasks.push(m.label + "(未選認領組員)");
  });

  if (String(movies.group_empathy_essay || d.group_empathy_essay || "").trim() === "") {
    missingTasks.push("任務三-M7小組宣言(未填)");
  }

  const unclaimedMembers = (members || []).filter(m => !claimedSet.has(m));
  return {
    complete: missingTasks.length === 0 && unclaimedMembers.length === 0,
    missingTasks: missingTasks,
    unclaimedMembers: unclaimedMembers
  };
}

function endocrineGroupTasks(detail) {
  const d = detail || {};
  const tasks = {};
  function add(id, source, fields, assignee) {
    const src = source || {};
    const answers = {};
    fields.forEach(field => {
      const value = src[field];
      if (typeof value === "string" && value.trim()) answers[field] = value.trim();
      else if (Array.isArray(value) && value.length && value.every(item => typeof item === "string")) {
        answers[field] = Array.from(new Set(value)).sort();
      }
    });
    if (!Object.keys(answers).length) return;
    const seat = nervousSeat(assignee);
    tasks[id] = { answers, seat, complete: Object.keys(answers).length === fields.length };
  }

  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const item = (d.glands || {})[g] || {};
    add("腺體" + g, item, ["name", "hormone", "disease"], item.assignee);
  });
  const enz = d.compareEnzyme || {};
  add("酵素vs激素表", enz, ["same", "enz_duct", "hor_duct", "enz_transport", "hor_transport", "enz_func", "hor_func"], enz.assignee);
  const cmp = d.compareNervous || d.compare || {};
  add("內分泌vs神經表", cmp, ["trans_endo", "trans_nerv", "speed_endo", "speed_nerv", "scope_endo", "scope_nerv", "time_endo", "time_nerv"], cmp.assignee);

  const mv = d.movies || {};
  add("M1侏儒症", mv, ["m1_disease", "m1_cause", "m1_reason"], mv.m1_assignee);
  add("M2甲狀腺", mv, ["m2_symptoms", "m2_diff"], mv.m2_assignee);
  add("M3副甲狀腺", mv, ["m3_symptom", "m3_calcium_reason"], mv.m3_assignee);
  add("M4腎上腺", mv, ["m4_hormone", "m4_location", "m4_responses"], mv.m4_assignee);
  add("M5糖尿病", mv, ["m5_disease", "m5_reason"], mv.m5_assignee);
  add("M6胰島素", mv, ["m6_reason_select", "m6_drug"], mv.m6_assignee);
  const essaySrc = { group_empathy_essay: mv.group_empathy_essay || d.group_empathy_essay || "" };
  add("M7小組宣言", essaySrc, ["group_empathy_essay"], "");
  return tasks;
}

function scoreEndocrineGroup(detail) {
  const d = detail || {};
  const g = d.glands || {};
  const enz = d.compareEnzyme || {};
  const cmp = d.compareNervous || d.compare || {};
  const mv = d.movies || {};
  let score = 0;
  const breakdownList = [];

  // 【任務一：腺體座標地圖 (共 30 分，6 題各 5 分)】
  if (g.A && g.A.name === "腦垂腺" && g.A.hormone === "生長激素") { score += 5; breakdownList.push("腺體A腦垂腺正確 (+5)"); }
  if (g.B && g.B.name === "甲狀腺" && g.B.hormone === "甲狀腺素") { score += 5; breakdownList.push("腺體B甲狀腺正確 (+5)"); }
  if (g.C && g.C.name === "副甲狀腺" && g.C.hormone === "副甲狀腺素") { score += 5; breakdownList.push("腺體C副甲狀腺正確 (+5)"); }
  if (g.D && g.D.name === "腎上腺" && g.D.hormone === "腎上腺素") { score += 5; breakdownList.push("腺體D腎上腺正確 (+5)"); }
  if (g.E && g.E.name === "胰島" && g.E.hormone === "胰島素與升糖素") { score += 5; breakdownList.push("腺體E胰島正確 (+5)"); }
  if (g.F && g.F.name === "性腺" && g.F.hormone === "雄性/雌性激素") { score += 5; breakdownList.push("腺體F性腺正確 (+5)"); }

  // 【任務二：雙重生理機制比較模型 (共 30 分)】
  let enzScore = 0;
  if (enz.same === "生物體製造") enzScore += 3;
  if (enz.enz_duct === "有導管" && enz.hor_duct === "無導管") enzScore += 4;
  if (enz.enz_transport === "導管排至體腔或體外" && enz.hor_transport === "血液循環") enzScore += 4;
  if (enz.enz_func === "生物催化劑" && enz.hor_func === "化學調節") enzScore += 4;
  if (enzScore > 0) { score += enzScore; breakdownList.push("任務二酵素激素比較 (+" + enzScore + ")"); }

  let cmpScore = 0;
  if (cmp.trans_endo === "血液" && cmp.trans_nerv === "神經元") cmpScore += 4;
  if (cmp.speed_endo === "較慢" && cmp.speed_nerv === "迅速") cmpScore += 4;
  if (cmp.scope_endo === "廣泛" && cmp.scope_nerv === "局部") cmpScore += 4;
  if (cmp.time_endo === "持久" && cmp.time_nerv === "短暫") cmpScore += 3;
  if (cmpScore > 0) { score += cmpScore; breakdownList.push("任務二神經內分泌比較 (+" + cmpScore + ")"); }

  // 【任務三：電影深度實測與社會同理素養 (共 40 分)】
  if (mv.m1_disease === "侏儒症" && mv.m1_cause === "腦垂腺生長激素不足") { score += 5; breakdownList.push("M1侏儒症辨析正確 (+5)"); }
  const m1Reason = String(mv.m1_reason || "").trim();
  if (m1Reason.includes("智力") || m1Reason.includes("心智") || m1Reason.includes("腦") || m1Reason.includes("聰明") || m1Reason.includes("正常")) {
    score += 3; breakdownList.push("M1侏儒呆小依據精準 (+3)");
  }

  const m2Syms = Array.isArray(mv.m2_symptoms) ? mv.m2_symptoms : [];
  const hasM2Traps = m2Syms.some(s => ["眼球凸出吃不胖", "血鈣過低抽搐"].includes(s));
  let m2Score = 0;
  if (m2Syms.includes("嗜睡疲倦") && m2Syms.includes("體重難下降") && !hasM2Traps) m2Score += 3;
  if (mv.m2_diff === "亢進消瘦低下肥胖") m2Score += 2;
  if (m2Score > 0) { score += m2Score; breakdownList.push("M2甲狀腺辨析 (+" + m2Score + ")"); }

  let m3Score = 0;
  if (mv.m3_symptom === "血鈣過低抽搐痙攣") m3Score += 2;
  const m3Reason = String(mv.m3_calcium_reason || "").trim();
  if (m3Reason.includes("鈣") || m3Reason.includes("抽搐") || m3Reason.includes("平衡") || m3Reason.includes("副甲狀腺") || m3Reason.includes("補充")) m3Score += 3;
  if (m3Score > 0) { score += m3Score; breakdownList.push("M3副甲狀腺血鈣 (+" + m3Score + ")"); }

  let m4Score = 0;
  if (mv.m4_hormone === "腎上腺素" && mv.m4_location === "腎臟上方") m4Score += 3;
  const m4Resps = Array.isArray(mv.m4_responses) ? mv.m4_responses : [];
  if (m4Resps.includes("心搏加快呼吸急促") && m4Resps.includes("腸胃蠕動減慢") && !m4Resps.includes("胃液大量分泌幫助消化")) m4Score += 2;
  if (m4Score > 0) { score += m4Score; breakdownList.push("M4腎上腺緊急反應 (+" + m4Score + ")"); }

  let m5Score = 0;
  if (mv.m5_disease === "糖尿病") m5Score += 2;
  const m5Reason = String(mv.m5_reason || "").trim();
  if (m5Reason.includes("感覺") || m5Reason.includes("麻") || m5Reason.includes("燙") || m5Reason.includes("知覺") || m5Reason.includes("循環") || m5Reason.includes("神經")) m5Score += 3;
  if (m5Score > 0) { score += m5Score; breakdownList.push("M5糖尿病末梢病變 (+" + m5Score + ")"); }

  if (mv.m6_reason_select === "第一型糖尿病需補充胰島素" && mv.m6_drug === "胰島素") { score += 4; breakdownList.push("M6胰島素治療正確 (+4)"); }

  const groupEmpathy = String(mv.group_empathy_essay || d.group_empathy_essay || "").trim();
  const empathyWords = ["陪伴", "尊重", "包容", "勇敢", "支持", "幫助", "同理", "不要嘲笑", "不排斥", "愛心", "關懷"];
  if (groupEmpathy.length >= 20 && empathyWords.some(w => groupEmpathy.includes(w))) {
    score += 8; breakdownList.push("M7小組情意素養宣言深刻真誠 (+8)");
  } else if (groupEmpathy.length >= 8) {
    score += 5; breakdownList.push("M7情意素養基本填寫 (+5)");
  }

  return { score: Math.min(100, score), breakdown: breakdownList };
}

function submitEndocrineGroup(ss, data) {
  const cls = String(data.studentClass || data.class || "").trim();
  const group = String(data.seatOrGroup || data.studentSeat || data.studentGroup || "").replace(/^0+/, "").trim();
  const members = nervousMembers(data.nameOrMembers || data.groupMembers || data.studentName || "");

  if (isClassSubmissionLocked("4-2", cls)) {
    return nervousResult({
      status: "locked",
      message: "🔒 目前老師已暫停【" + cls + " 班】收卷（防下課偷抄鎖定中），請待上課老師開放後再送出！"
    });
  }
  if (!isValidNervousClass(cls) || !/^[1-8]$/.test(group) || members.length < 3 || members.length > 6) {
    return nervousResult({ status: "warning", message: "請確認班級、組別（1～8 組）與出席組員座號（3～6 人）。" });
  }

  const incoming = endocrineGroupTasks(nervousDetail(data.detailData));
  const taskIds = Object.keys(incoming);
  if (!taskIds.length) {
    return nervousResult({ status: "warning", message: "請先填寫至少一項小組任務，再按下送出喔！" });
  }
  const missingClaimTasks = taskIds.filter(id => id !== "M7小組宣言" && !members.includes(incoming[id].seat));
  if (missingClaimTasks.length > 0) {
    return nervousResult({
      status: "warning",
      message: "請先為本台已作答的以下任務選好「認領組員座號」：\n• " + missingClaimTasks.join("\n• ")
    });
  }

  let sheet = getEndocrineRawSheet(ss, true);
  const rows = nervousRows(sheet);
  const groupPadded = String(group).padStart(2, "0");

  // 🛡️ 跨組重複組員阻擋
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[1] || "").trim() !== cls || String(r[4] || "").trim() !== "group") continue;
    const rGrp = String(parseInt(String(r[2] || "").replace(/^'/, ""), 10) || "").trim();
    if (rGrp && rGrp !== group) {
      const rMems = nervousMembers(r[3] || "");
      const overlap = members.filter(m => rMems.includes(m));
      if (overlap.length > 0) {
        return nervousResult({
          status: "member_in_other_group",
          existingGroup: rGrp,
          existingMembers: rMems,
          overlapSeats: overlap,
          message: "⚠️ 系統偵測到座號【" + overlap.join("、") + " 號】目前已經登記在【" + cls + " 班 第 " + rGrp + " 組】（組員：" + rMems.join("、") + "）！\n\n• 如果您們本來就是第 " + rGrp + " 組，請切回「第 " + rGrp + " 組」再送出；\n• 如果剛才不小心選錯成第 " + rGrp + " 組，請通知老師從儀表板點開第 " + rGrp + " 組一鍵搬移或刪除！"
        });
      }
    }
  }

  const index = rows.findIndex(r => String(r[1] || "").trim() === cls && String(r[4] || "").trim() === "group" && nervousSeat(r[2]) === groupPadded);
  const oldRow = index >= 0 ? rows[index] : null;
  const existingMems = oldRow ? nervousMembers(oldRow[3] || "") : [];
  if (oldRow && existingMems.length > 0 && JSON.stringify(existingMems) !== JSON.stringify(members)) {
    return nervousResult({
      status: "warning",
      message: "🚫 " + cls + " 班 第 " + group + " 組目前已由【" + existingMems.join("、") + " 號】登記！\n請核對是否選錯組別；若是別組誤選您們的組號，請通知老師從儀表板點開第 " + group + " 組一鍵搬移或刪除即可釋放名額！"
    });
  }

  const previous = nervousDetail(oldRow && oldRow[7]);
  const existing = endocrineGroupTasks(previous);

  // 同題不同值衝突確認
  const conflicts = taskIds.filter(id => {
    if (!existing[id]) return false;
    const prior = existing[id];
    const next = incoming[id];
    return Object.keys(next.answers).some(field => field in prior.answers &&
      JSON.stringify(prior.answers[field]) !== JSON.stringify(next.answers[field])) ||
      Boolean(prior.seat && next.seat && prior.seat !== next.seat);
  });
  const revision = oldRow ? Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify(oldRow)
  )) : "";
  if (conflicts.length && data.confirmedRevision !== revision) {
    return nervousResult({ status: "conflict", tasks: conflicts, revision });
  }

  // 🧩 逐題合併 15 項任務（保留他台已交任務＋合併本台新填欄位）
  const mergedDetail = {
    class: cls, groupNum: group, groupSize: String(members.length), members,
    glands: {}, compareEnzyme: {}, compareNervous: {}, movies: {}
  };
  const mAssigneeMap = {
    "M1侏儒症": "m1_assignee", "M2甲狀腺": "m2_assignee", "M3副甲狀腺": "m3_assignee",
    "M4腎上腺": "m4_assignee", "M5糖尿病": "m5_assignee", "M6胰島素": "m6_assignee"
  };

  Array.from(new Set(Object.keys(existing).concat(taskIds))).forEach(id => {
    const prevT = existing[id] || { answers: {}, seat: "" };
    const nextT = incoming[id] || { answers: {}, seat: "" };
    const answers = Object.assign({}, prevT.answers, nextT.answers);
    const seat = nextT.seat || prevT.seat || "";
    if (/^腺體[A-F]$/.test(id)) {
      const gKey = id.replace("腺體", "");
      mergedDetail.glands[gKey] = Object.assign({ assignee: seat }, answers);
    } else if (id === "酵素vs激素表") {
      mergedDetail.compareEnzyme = Object.assign({ assignee: seat }, answers);
    } else if (id === "內分泌vs神經表") {
      mergedDetail.compareNervous = Object.assign({ assignee: seat }, answers);
    } else if (mAssigneeMap[id]) {
      Object.assign(mergedDetail.movies, answers);
      mergedDetail.movies[mAssigneeMap[id]] = seat;
    } else if (id === "M7小組宣言") {
      Object.assign(mergedDetail.movies, answers);
    }
  });

  const missingInfo = getEndocrineGroupMissingInfo(mergedDetail, members);
  mergedDetail.complete = missingInfo.complete;
  mergedDetail.missingTasks = missingInfo.missingTasks;
  mergedDetail.unclaimedMembers = missingInfo.unclaimedMembers;

  const result = scoreEndocrineGroup(mergedDetail);
  const missingSummaryNote = missingInfo.complete ? "" : (
    "【尚未全齊" +
    (missingInfo.missingTasks.length ? "｜缺：" + missingInfo.missingTasks.join("、") : "") +
    (missingInfo.unclaimedMembers.length ? "｜未認領組員：" + missingInfo.unclaimedMembers.join(",") : "") +
    "】 "
  );
  const nowTs = data.timestamp || new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
  const values = [nowTs, cls, "'" + groupPadded, members.join(", "), "group",
    result.score, missingSummaryNote + result.breakdown.join("； "), JSON.stringify(mergedDetail)];

  if (oldRow) {
    clearSheetFilterSafely(sheet);
    sheet.getRange(index + 2, 1, 1, 8).setValues([values]);
    SpreadsheetApp.flush();
  } else {
    safeAppendRow(sheet, values);
  }

  safeSortSheet(sheet, [
    { column: 2, ascending: true }, { column: 3, ascending: true }
  ]);
  updateEndocrineSummary(ss);
  SpreadsheetApp.flush();

  const verify = verifyGroupRowInSheet(sheet, cls, group, result.score, false);
  const receiptId = "4-2-" + cls + "-G" + group + "-" + Utilities.formatDate(new Date(), "Asia/Taipei", "HHmmss");
  if (!verify.ok) {
    return nervousResult({
      status: "error",
      verifiedInSheet: false,
      message: "⚠️ 雲端試算表回讀驗證失敗！系統尚未確認本組寫入入帳，請立即再按一次「送出」，或截圖由老師於儀表板一鍵補登！"
    });
  }

  return nervousResult({
    status: "success",
    verifiedInSheet: true,
    verifiedTaskCount: Object.keys(endocrineGroupTasks(mergedDetail)).length,
    totalTaskCount: 15,
    receiptId: receiptId,
    complete: missingInfo.complete,
    recordedScore: result.score,
    missingTasks: missingInfo.missingTasks,
    unclaimedMembers: missingInfo.unclaimedMembers,
    breakdown: result.breakdown,
    message: missingInfo.complete
      ? ("🎉 全組 15 項任務已合併全齊！目前得分 " + result.score + " 分")
      : ("✅ 已自動合併全組答案（目前實得 " + result.score + " 分），尚有缺漏待他台或本台補齊")
  });
}

function getNervousGroupMissingInfo(mergedDetail, members) {
  if (mergedDetail && mergedDetail.manual === true) {
    return { complete: true, missingTasks: [], unclaimedMembers: [] };
  }
  const requiredIds = ["A", "B", "C", "D", "比較表一", "比較表二", "安全車距", "酒駕分析", "行動承諾"];
  const labelMap = {
    A: "任務一-中樞A", B: "任務一-中樞B", C: "任務一-中樞C", D: "任務一-中樞D",
    "比較表一": "任務二-比較表一", "比較表二": "任務二-比較表二",
    "安全車距": "任務三-安全車距", "酒駕分析": "任務三-酒駕分析", "行動承諾": "任務三-行動承諾"
  };
  const taskMap = nervousGroupTasks(mergedDetail);
  const missingTasks = [];
  requiredIds.forEach(id => {
    const t = taskMap[id];
    if (!t) {
      missingTasks.push(labelMap[id] + "(未填)");
    } else if (!t.complete) {
      missingTasks.push(labelMap[id] + "(有漏格)");
    } else if (id !== "行動承諾" && !t.seat) {
      missingTasks.push(labelMap[id] + "(未選認領組員)");
    }
  });
  const claimedSeats = new Set(Object.values(taskMap).map(t => t.seat).filter(Boolean));
  const unclaimedMembers = (members || []).filter(m => !claimedSeats.has(m));
  return {
    complete: missingTasks.length === 0 && unclaimedMembers.length === 0,
    missingTasks: missingTasks,
    unclaimedMembers: unclaimedMembers
  };
}

function submitNervousGroup(ss, data) {
  const cls = String(data.studentClass || data.class || "").trim();
  const group = String(data.studentGroup || data.seatOrGroup || "").trim();
  const members = nervousMembers(data.groupMembers || data.nameOrMembers);
  if (!isValidNervousClass(cls) || !/^[1-8]$/.test(group) || members.length < 3 || members.length > 6) {
    return nervousResult({ status: "warning", message: "請確認班級、組別與出席組員座號。" });
  }
  const incoming = nervousGroupTasks(nervousDetail(data.detailData));
  const taskIds = Object.keys(incoming);
  if (!taskIds.length || taskIds.some(id => id !== "行動承諾" && !members.includes(incoming[id].seat))) {
    return nervousResult({ status: "warning", message: "請先填寫至少一項任務，並為本次作答的任務選擇認領組員。" });
  }

  const sheetName = nervousSheetName("小組作答紀錄");
  let sheet = ss.getSheetByName(sheetName);
  const rows = nervousRows(sheet);
  const index = rows.findIndex(row => String(row[1]).trim() === cls && nervousSeat(row[2]) === nervousSeat(group));
  const oldRow = index >= 0 ? rows[index] : null;
  const previous = nervousDetail(oldRow && oldRow[7]);
  const existing = nervousGroupTasks(previous);
  const mergedDetail = {
    class: cls, groupNum: group, groupSize: String(members.length), members,
    centers: {}, compare1: {}, compare2: {}, traffic: {}
  };

  // 🛡️ 檢查組員是否已登記於同班其他組別（防範同一批同學不小心同時佔用兩組！）
  const crossGroupConflicts = [];
  rows.forEach(row => {
    const rCls = String(row[1] || "").trim();
    const rGrp = String(parseInt(String(row[2] || "").replace(/^'/, ""), 10) || row[4] || "").trim();
    if (rCls === cls && rGrp && rGrp !== group) {
      const rMems = nervousMembers(row[3]);
      const overlap = members.filter(m => rMems.includes(m));
      if (overlap.length > 0) {
        crossGroupConflicts.push({
          existingGroup: rGrp,
          existingMembers: rMems,
          overlapSeats: overlap
        });
      }
    }
  });
  if (crossGroupConflicts.length > 0) {
    const c0 = crossGroupConflicts[0];
    return nervousResult({
      status: "member_in_other_group",
      existingGroup: c0.existingGroup,
      existingMembers: c0.existingMembers,
      overlapSeats: c0.overlapSeats,
      message: "⚠️ 系統偵測到座號【" + c0.overlapSeats.join("、") + " 號】目前已經登記在【" + cls + " 班 第 " + c0.existingGroup + " 組】（組員：" + c0.existingMembers.join("、") + "）！\n\n• 如果您們本來就是第 " + c0.existingGroup + " 組，請切回「第 " + c0.existingGroup + " 組」再送出；\n• 如果剛才不小心選錯成第 " + c0.existingGroup + " 組，請先通知老師於儀表板點開第 " + c0.existingGroup + " 組「一鍵搬移或刪除」，再送出即可！"
    });
  }

  const sameTeam = !oldRow || JSON.stringify(nervousMembers(oldRow[3])) === JSON.stringify(members);
  if (!sameTeam) {
    const existingMems = nervousMembers(oldRow[3]);
    return nervousResult({
      status: "warning",
      message: "🚫 " + cls + " 班 第 " + group + " 組目前已被【" + existingMems.join("、") + " 號】登記！\n請核對是否選錯組別；若是別組誤選了您們的組號，請通知老師從儀表板點開第 " + group + " 組一鍵搬移或刪除即可釋放名額！"
    });
  }
  const conflicts = taskIds.filter(id => {
    if (!existing[id]) return false;
    const prior = existing[id];
    const next = incoming[id];
    return Object.keys(next.answers).some(field => field in prior.answers &&
      JSON.stringify(prior.answers[field]) !== JSON.stringify(next.answers[field])) ||
      Boolean(prior.seat && next.seat && prior.seat !== next.seat);
  });
  const revision = oldRow ? Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify(oldRow)
  )) : "";
  if (conflicts.length && data.confirmedRevision !== revision) {
    return nervousResult({ status: "conflict", tasks: conflicts, revision });
  }

  Array.from(new Set(Object.keys(existing).concat(taskIds))).forEach(id => {
    const previousTask = existing[id] || { answers: {}, seat: "" };
    const nextTask = incoming[id] || { answers: {}, seat: "" };
    const answers = Object.assign({}, previousTask.answers, nextTask.answers);
    const seat = nextTask.seat || previousTask.seat;
    if (/^[A-D]$/.test(id)) mergedDetail.centers[id] = Object.assign({ assignee: seat }, answers);
    else if (id === "比較表一") mergedDetail.compare1 = Object.assign({ assignee: seat }, answers);
    else if (id === "比較表二") mergedDetail.compare2 = Object.assign({ assignee: seat }, answers);
    else {
      Object.assign(mergedDetail.traffic, answers);
      if (id === "安全車距") mergedDetail.traffic.t1_assignee = seat;
      if (id === "酒駕分析") mergedDetail.traffic.t2_assignee = seat;
    }
  });

  const missingInfo = getNervousGroupMissingInfo(mergedDetail, members);
  const complete = missingInfo.complete;
  mergedDetail.complete = complete;
  mergedDetail.missingTasks = missingInfo.missingTasks;
  mergedDetail.unclaimedMembers = missingInfo.unclaimedMembers;
  const result = scoreNervousGroup(mergedDetail);
  if (!sheet) sheet = ss.insertSheet(sheetName);
  if (!sheet.getLastRow()) {
    sheet.appendRow(["時間戳記","班級","座號","姓名","組別/模式","系統初評分數","評分明細","作答詳情 (JSON 原始紀錄)"]);
    formatBioSheet(sheet);
  }
  const missingSummaryNote = complete ? "" : (
    "【尚未全齊" +
    (missingInfo.missingTasks.length ? "｜缺：" + missingInfo.missingTasks.join("、") : "") +
    (missingInfo.unclaimedMembers.length ? "｜未認領組員：" + missingInfo.unclaimedMembers.join(",") : "") +
    "】 "
  );
  // ✅ 先照實計分顯示目前得分（不再留白讓師生困惑），同時明確標記缺漏項目！
  const values = [new Date(), cls, "'" + nervousSeat(group), members.join(", "), group,
    result.score, missingSummaryNote + result.breakdown.join("； "), JSON.stringify(mergedDetail)];
  if (oldRow) {
    clearSheetFilterSafely(sheet);
    sheet.getRange(index + 2, 1, 1, 8).setValues([values]);
    SpreadsheetApp.flush();
  } else {
    safeAppendRow(sheet, values);
  }
  safeSortSheet(sheet, [
    {column: 2, ascending: true}, {column: 3, ascending: true}
  ]);
  SpreadsheetApp.flush();
  updateNervousSummary(ss);
  SpreadsheetApp.flush();

  const verify = verifyGroupRowInSheet(sheet, cls, group, result.score, true);
  const receiptId = "4-1-" + cls + "-G" + group + "-" + Utilities.formatDate(new Date(), "Asia/Taipei", "HHmmss");
  if (!verify.ok) {
    return nervousResult({
      status: "error",
      verifiedInSheet: false,
      message: "⚠️ 雲端試算表回讀驗證失敗！系統尚未確認本組寫入入帳，請立即再按一次「送出」，或截圖由老師於儀表板一鍵補登！"
    });
  }

  return nervousResult({
    status: "success",
    verifiedInSheet: true,
    verifiedTaskCount: Object.keys(nervousGroupTasks(mergedDetail)).length,
    totalTaskCount: 9,
    receiptId: receiptId,
    complete: complete,
    recordedScore: result.score,
    missingTasks: missingInfo.missingTasks,
    unclaimedMembers: missingInfo.unclaimedMembers,
    breakdown: result.breakdown
  });
}

// ==================== 🛡️ 小組防掉單四重保險核心工具（v6.16） ====================
function mergeEndocrineGroupDetails(cls, group, members, existingDetail, incomingDetail) {
  const existing = endocrineGroupTasks(existingDetail || {});
  const incoming = endocrineGroupTasks(incomingDetail || {});
  const mergedDetail = {
    class: cls, groupNum: String(group), groupSize: String((members || []).length), members: members || [],
    glands: {}, compareEnzyme: {}, compareNervous: {}, movies: {}
  };
  const mAssigneeMap = {
    "M1侏儒症": "m1_assignee", "M2甲狀腺": "m2_assignee", "M3副甲狀腺": "m3_assignee",
    "M4腎上腺": "m4_assignee", "M5糖尿病": "m5_assignee", "M6胰島素": "m6_assignee"
  };
  const allIds = Array.from(new Set(Object.keys(existing).concat(Object.keys(incoming))));
  allIds.forEach(function(id) {
    const prevT = existing[id] || { answers: {}, seat: "" };
    const nextT = incoming[id] || { answers: {}, seat: "" };
    const answers = Object.assign({}, prevT.answers, nextT.answers);
    const seat = nextT.seat || prevT.seat || "";
    if (/^腺體[A-F]$/.test(id)) {
      const gKey = id.replace("腺體", "");
      mergedDetail.glands[gKey] = Object.assign({ assignee: seat }, answers);
    } else if (id === "酵素vs激素表") {
      mergedDetail.compareEnzyme = Object.assign({ assignee: seat }, answers);
    } else if (id === "內分泌vs神經表") {
      mergedDetail.compareNervous = Object.assign({ assignee: seat }, answers);
    } else if (mAssigneeMap[id]) {
      Object.assign(mergedDetail.movies, answers);
      mergedDetail.movies[mAssigneeMap[id]] = seat;
    } else if (id === "M7小組宣言") {
      Object.assign(mergedDetail.movies, answers);
    }
  });
  return { mergedDetail: mergedDetail, taskCount: allIds.length };
}

function mergeNervousGroupDetails(cls, group, members, existingDetail, incomingDetail) {
  const existing = nervousGroupTasks(existingDetail || {});
  const incoming = nervousGroupTasks(incomingDetail || {});
  const mergedDetail = {
    class: cls, groupNum: String(group), groupSize: String((members || []).length), members: members || [],
    centers: {}, compare1: {}, compare2: {}, traffic: {}
  };
  const allIds = Array.from(new Set(Object.keys(existing).concat(Object.keys(incoming))));
  allIds.forEach(function(id) {
    const prevT = existing[id] || { answers: {}, seat: "" };
    const nextT = incoming[id] || { answers: {}, seat: "" };
    const answers = Object.assign({}, prevT.answers, nextT.answers);
    const seat = nextT.seat || prevT.seat || "";
    if (/^[A-D]$/.test(id)) mergedDetail.centers[id] = Object.assign({ assignee: seat }, answers);
    else if (id === "比較表一") mergedDetail.compare1 = Object.assign({ assignee: seat }, answers);
    else if (id === "比較表二") mergedDetail.compare2 = Object.assign({ assignee: seat }, answers);
    else {
      Object.assign(mergedDetail.traffic, answers);
      if (id === "安全車距") mergedDetail.traffic.t1_assignee = seat;
      if (id === "酒駕分析") mergedDetail.traffic.t2_assignee = seat;
    }
  });
  return { mergedDetail: mergedDetail, taskCount: allIds.length };
}

function verifyGroupRowInSheet(sheet, cls, groupNum, expectedScore, is41) {
  try {
    if (!sheet || sheet.getLastRow() <= 1) return { ok: false };
    const targetPad = nervousSeat(groupNum);
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (String(r[1] || "").trim() !== cls) continue;
      if (!is41 && String(r[4] || "").trim() !== "group") continue;
      if (nervousSeat(r[2]) !== targetPad) continue;
      if (Number(r[5]) === Number(expectedScore)) {
        return { ok: true, rowNum: i + 2, savedScore: Number(r[5]) };
      }
    }
    return { ok: false };
  } catch (e) {
    return { ok: false };
  }
}

function handleSaveGroupDraft(ss, sheetId, data) {
  if (sheetId !== "4-1" && sheetId !== "4-2") {
    return nervousResult({ status: "warning", message: "此單元不支援小組暫存。" });
  }
  const is41 = (sheetId === "4-1");
  const cls = String(data.studentClass || data.class || "").trim();
  const group = String(data.groupNum || data.seatOrGroup || data.studentGroup || "").replace(/^0+/, "").trim();
  const incomingMembers = nervousMembers(data.members || data.nameOrMembers || data.groupMembers || "");

  if (isClassSubmissionLocked(sheetId, cls)) {
    return nervousResult({
      status: "locked",
      message: "🔒 目前為下課鎖定時段，老師已暫停收卷與小組雲端存檔，請待上課開放後再繼續！"
    });
  }
  if (!isValidNervousClass(cls) || !/^[1-8]$/.test(group) || incomingMembers.length < 3 || incomingMembers.length > 6) {
    return nervousResult({ status: "warning", message: "請先選好班級、組別（1～8 組）與至少 3 位組員座號。" });
  }

  const incomingDetail = nervousDetail(data.detailData);
  const incomingTasks = is41 ? nervousGroupTasks(incomingDetail) : endocrineGroupTasks(incomingDetail);
  const incomingTaskCount = Object.keys(incomingTasks).length;

  const sheetName = "單元" + sheetId + "小組暫存進度";
  let sheet = ss.getSheetByName(sheetName);
  const matchingRows = [];
  if (sheet && sheet.getLastRow() > 1) {
    const vals = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
    for (let i = 0; i < vals.length; i++) {
      const rCls = String(vals[i][1] || "").trim();
      const rGrp = String(parseInt(String(vals[i][2] || "").replace(/^'/, ""), 10) || "").trim();
      if (rCls === cls && rGrp === group) {
        matchingRows.push({ rowNum: i + 2, members: nervousMembers(vals[i][3]), detail: nervousDetail(vals[i][6]), rawRow: vals[i] });
      }
    }
  }

  // 空平板防覆蓋：沒有任何已填題目且雲端也沒有舊暫存時，直接略過寫入
  if (incomingTaskCount === 0 && matchingRows.length === 0) {
    return nervousResult({
      status: "skipped",
      sheetId: sheetId,
      studentClass: cls,
      groupNum: group,
      completedTasks: 0,
      totalTasks: is41 ? 9 : 15,
      previewScore: 0,
      message: "目前尚未填寫任何小組任務，略過空白暫存。"
    });
  }

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(["最後暫存時間", "班級", "組別", "組員座號", "已完成項數", "預估分數", "草稿內容 (JSON)"]);
    sheet.setFrozenRows(1);
  }

  let mergedDetail = {};
  let finalMembers = incomingMembers.slice();
  if (matchingRows.length > 0) {
    const oldMemSet = [];
    matchingRows.forEach(function(mr) {
      mr.members.forEach(function(m) { if (oldMemSet.indexOf(m) < 0) oldMemSet.push(m); });
      const resOld = is41
        ? mergeNervousGroupDetails(cls, group, finalMembers, mergedDetail, mr.detail)
        : mergeEndocrineGroupDetails(cls, group, finalMembers, mergedDetail, mr.detail);
      mergedDetail = resOld.mergedDetail;
    });
    if (finalMembers.length < 3 && oldMemSet.length >= 3) {
      finalMembers = oldMemSet.slice(0, 6).sort();
    }
  }
  const mergeRes = is41
    ? mergeNervousGroupDetails(cls, group, finalMembers, mergedDetail, incomingDetail)
    : mergeEndocrineGroupDetails(cls, group, finalMembers, mergedDetail, incomingDetail);
  mergedDetail = mergeRes.mergedDetail;

  const missingInfo = is41
    ? getNervousGroupMissingInfo(mergedDetail, finalMembers)
    : getEndocrineGroupMissingInfo(mergedDetail, finalMembers);
  const scoreRes = is41 ? scoreNervousGroup(mergedDetail) : scoreEndocrineGroup(mergedDetail);
  const totalTasks = is41 ? 9 : 15;
  const completedTasks = Math.max(0, totalTasks - missingInfo.missingTasks.length);
  mergedDetail.complete = missingInfo.complete;
  mergedDetail.missingTasks = missingInfo.missingTasks;
  mergedDetail.unclaimedMembers = missingInfo.unclaimedMembers;

  const tsNow = data.timestamp || new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
  const rowValues = [
    tsNow,
    cls,
    "'" + nervousSeat(group),
    finalMembers.join(", "),
    completedTasks,
    scoreRes.score,
    JSON.stringify(mergedDetail)
  ];

  if (matchingRows.length > 0) {
    clearSheetFilterSafely(sheet);
    sheet.getRange(matchingRows[0].rowNum, 1, 1, 7).setValues([rowValues]);
    for (let del = matchingRows.length - 1; del >= 1; del--) {
      sheet.deleteRow(matchingRows[del].rowNum);
    }
    SpreadsheetApp.flush();
  } else {
    safeAppendRow(sheet, rowValues);
  }

  return nervousResult({
    status: "success",
    sheetId: sheetId,
    studentClass: cls,
    groupNum: group,
    members: finalMembers,
    completedTasks: completedTasks,
    totalTasks: totalTasks,
    previewScore: scoreRes.score,
    complete: missingInfo.complete,
    missingTasks: missingInfo.missingTasks,
    unclaimedMembers: missingInfo.unclaimedMembers,
    draftData: mergedDetail,
    message: "☁️ 已雲端暫存第 " + group + " 組進度（已填 " + completedTasks + "/" + totalTasks + " 項 · 預估 " + scoreRes.score + " 分）"
  });
}

function handlePromoteGroupDraft(ss, sheetId, data) {
  if (sheetId !== "4-1" && sheetId !== "4-2") {
    return nervousResult({ status: "warning", message: "此單元不支援小組暫存轉正式。" });
  }
  const is41 = (sheetId === "4-1");
  const cls = String(data.studentClass || data.class || "").trim();
  const group = String(data.groupNum || "").replace(/^0+/, "").trim();
  if (!isValidNervousClass(cls) || !/^[1-8]$/.test(group)) {
    return nervousResult({ status: "warning", message: "請指定正確的班級與組別（1～8 組）。" });
  }

  const gdSheet = ss.getSheetByName("單元" + sheetId + "小組暫存進度");
  if (!gdSheet || gdSheet.getLastRow() <= 1) {
    return nervousResult({ status: "warning", message: "找不到單元 " + sheetId + " 的小組暫存進度表。" });
  }
  const gdRows = gdSheet.getRange(2, 1, gdSheet.getLastRow() - 1, 7).getValues();
  let foundDraft = null;
  for (let i = gdRows.length - 1; i >= 0; i--) {
    const rCls = String(gdRows[i][1] || "").trim();
    const rGrp = String(parseInt(String(gdRows[i][2] || "").replace(/^'/, ""), 10) || "").trim();
    if (rCls === cls && rGrp === group) {
      foundDraft = gdRows[i];
      break;
    }
  }
  if (!foundDraft) {
    return nervousResult({ status: "warning", message: "查無 " + cls + " 班 第 " + group + " 組的小組雲端暫存。" });
  }

  const draftDetail = nervousDetail(foundDraft[6]);
  const draftMembers = parseRowMembers(foundDraft[3], draftDetail);
  const groupPadded = nervousSeat(group);
  const officialSheet = is41
    ? (ss.getSheetByName(nervousSheetName("小組作答紀錄")) || ss.insertSheet(nervousSheetName("小組作答紀錄")))
    : getEndocrineRawSheet(ss, true);
  if (is41 && !officialSheet.getLastRow()) {
    officialSheet.appendRow(["時間戳記","班級","座號","姓名","組別/模式","系統初評分數","評分明細","作答詳情 (JSON 原始紀錄)"]);
    formatBioSheet(officialSheet);
  }

  const rows = nervousRows(officialSheet);
  const existingIdx = rows.findIndex(function(r) {
    return String(r[1] || "").trim() === cls && nervousSeat(r[2]) === groupPadded && (is41 || String(r[4] || "").trim() === "group");
  });
  const oldRow = existingIdx >= 0 ? rows[existingIdx] : null;
  const oldDetail = oldRow ? nervousDetail(oldRow[7]) : {};
  const finalMembers = draftMembers.length >= 1 ? draftMembers : (oldRow ? nervousMembers(oldRow[3]) : []);
  const mergeRes = is41
    ? mergeNervousGroupDetails(cls, group, finalMembers, oldDetail, draftDetail)
    : mergeEndocrineGroupDetails(cls, group, finalMembers, oldDetail, draftDetail);
  const mergedDetail = mergeRes.mergedDetail;
  const missingInfo = is41
    ? getNervousGroupMissingInfo(mergedDetail, finalMembers)
    : getEndocrineGroupMissingInfo(mergedDetail, finalMembers);
  const scoreRes = is41 ? scoreNervousGroup(mergedDetail) : scoreEndocrineGroup(mergedDetail);
  mergedDetail.complete = missingInfo.complete;
  mergedDetail.missingTasks = missingInfo.missingTasks;
  mergedDetail.unclaimedMembers = missingInfo.unclaimedMembers;
  mergedDetail.promotedFromDraft = true;

  const missingSummaryNote = missingInfo.complete ? "【教師自小組暫存一鍵轉正式】 " : (
    "【教師自小組暫存轉正式｜尚未全齊" +
    (missingInfo.missingTasks.length ? "｜缺：" + missingInfo.missingTasks.join("、") : "") +
    (missingInfo.unclaimedMembers.length ? "｜未認領：" + missingInfo.unclaimedMembers.join(",") : "") +
    "】 "
  );
  const nowTs = is41 ? new Date() : new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
  const values = is41
    ? [nowTs, cls, "'" + groupPadded, finalMembers.join(", "), group, scoreRes.score, missingSummaryNote + scoreRes.breakdown.join("； "), JSON.stringify(mergedDetail)]
    : [nowTs, cls, "'" + groupPadded, finalMembers.join(", "), "group", scoreRes.score, missingSummaryNote + scoreRes.breakdown.join("； "), JSON.stringify(mergedDetail)];

  if (oldRow) {
    clearSheetFilterSafely(officialSheet);
    officialSheet.getRange(existingIdx + 2, 1, 1, 8).setValues([values]);
    SpreadsheetApp.flush();
  } else {
    safeAppendRow(officialSheet, values);
  }
  safeSortSheet(officialSheet, [{ column: 2, ascending: true }, { column: 3, ascending: true }]);
  SpreadsheetApp.flush();
  if (is41) updateNervousSummary(ss);
  else updateEndocrineSummary(ss);
  SpreadsheetApp.flush();

  const verify = verifyGroupRowInSheet(officialSheet, cls, group, scoreRes.score, is41);
  const receiptId = sheetId + "-" + cls + "-G" + group + "-PROM-" + Utilities.formatDate(new Date(), "Asia/Taipei", "HHmmss");
  if (!verify.ok) {
    return nervousResult({
      status: "error",
      verifiedInSheet: false,
      message: "⚠️ 轉正式後回讀驗證失敗，請重試一次。"
    });
  }
  return nervousResult({
    status: "success",
    verifiedInSheet: true,
    recordedScore: scoreRes.score,
    complete: missingInfo.complete,
    receiptId: receiptId,
    message: "✅ 已將 " + cls + " 班 第 " + group + " 組雲端暫存轉為正式小組成績（" + scoreRes.score + " 分）並更新總表！"
  });
}

function handleManualGroupGrade(ss, sheetId, data) {
  if (sheetId !== "4-1" && sheetId !== "4-2") {
    return nervousResult({ status: "warning", message: "此單元不支援手動補登小組成績。" });
  }
  const is41 = (sheetId === "4-1");
  const cls = String(data.studentClass || data.class || "").trim();
  const group = String(data.groupNum || "").replace(/^0+/, "").trim();
  const members = nervousMembers(data.members || data.nameOrMembers || "");
  const scoreVal = Number(data.score);
  const note = String(data.note || "教師核對平板畫面手動補登").trim();

  if (!isValidNervousClass(cls) || !/^[1-8]$/.test(group)) {
    return nervousResult({ status: "warning", message: "請確認班級與組別（1～8 組）。" });
  }
  if (!members.length) {
    return nervousResult({ status: "warning", message: "請填寫至少 1 位組員座號（例如：05, 11, 20, 24）。" });
  }
  if (!Number.isFinite(scoreVal) || scoreVal < 0 || scoreVal > 100) {
    return nervousResult({ status: "warning", message: "請輸入有效的成績（0～100 分）。" });
  }

  const groupPadded = nervousSeat(group);
  const officialSheet = is41
    ? (ss.getSheetByName(nervousSheetName("小組作答紀錄")) || ss.insertSheet(nervousSheetName("小組作答紀錄")))
    : getEndocrineRawSheet(ss, true);
  if (is41 && !officialSheet.getLastRow()) {
    officialSheet.appendRow(["時間戳記","班級","座號","姓名","組別/模式","系統初評分數","評分明細","作答詳情 (JSON 原始紀錄)"]);
    formatBioSheet(officialSheet);
  }

  const detail = {
    class: cls,
    groupNum: group,
    groupSize: String(members.length),
    members: members,
    manual: true,
    complete: true,
    missingTasks: [],
    unclaimedMembers: [],
    note: note
  };

  const rows = nervousRows(officialSheet);
  const existingIdx = rows.findIndex(function(r) {
    return String(r[1] || "").trim() === cls && nervousSeat(r[2]) === groupPadded && (is41 || String(r[4] || "").trim() === "group");
  });
  const nowTs = is41 ? new Date() : new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
  const values = is41
    ? [nowTs, cls, "'" + groupPadded, members.join(", "), group, scoreVal, "【教師手動補登】" + note, JSON.stringify(detail)]
    : [nowTs, cls, "'" + groupPadded, members.join(", "), "group", scoreVal, "【教師手動補登】" + note, JSON.stringify(detail)];

  if (existingIdx >= 0) {
    clearSheetFilterSafely(officialSheet);
    officialSheet.getRange(existingIdx + 2, 1, 1, 8).setValues([values]);
    SpreadsheetApp.flush();
  } else {
    safeAppendRow(officialSheet, values);
  }
  safeSortSheet(officialSheet, [{ column: 2, ascending: true }, { column: 3, ascending: true }]);
  SpreadsheetApp.flush();
  if (is41) updateNervousSummary(ss);
  else updateEndocrineSummary(ss);
  SpreadsheetApp.flush();

  const verify = verifyGroupRowInSheet(officialSheet, cls, group, scoreVal, is41);
  const receiptId = sheetId + "-" + cls + "-G" + group + "-MAN-" + Utilities.formatDate(new Date(), "Asia/Taipei", "HHmmss");
  if (!verify.ok) {
    return nervousResult({
      status: "error",
      verifiedInSheet: false,
      message: "⚠️ 手動補登後回讀驗證失敗，請再試一次。"
    });
  }
  return nervousResult({
    status: "success",
    verifiedInSheet: true,
    recordedScore: scoreVal,
    receiptId: receiptId,
    message: "✅ 已手動補登 " + cls + " 班 第 " + group + " 組小組成績（" + scoreVal + " 分，組員：" + members.join("、") + " 號）並同步總表！"
  });
}

function refreshNervousSummary() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    updateNervousSummary(SpreadsheetApp.getActiveSpreadsheet());
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function nervousSubmissionTime(value) {
  if (value instanceof Date) return value.getTime();
  const match = String(value || "").trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})[ ,，]*(上午|下午)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return Date.parse(value) || 0;
  const [, year, month, day, period, hour, minute, second] = match;
  const hour24 = period ? Number(hour) % 12 + (period === "下午" ? 12 : 0) : Number(hour);
  return Date.UTC(Number(year), Number(month) - 1, Number(day), hour24 - 8, Number(minute), Number(second || 0));
}

function updateNervousSummary(ss) {
  prepareNervousSheets(ss);
  const seats = new Map();
  function seatEntry(cls, seat) {
    const key = cls + "/" + seat;
    if (!seats.has(key)) seats.set(key, { cls, seat, names: new Map(), groups: new Map(), absent: false, submittedAt: 0 });
    return seats.get(key);
  }
  function scoreOf(value) {
    return value === "" || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  }
  function schoolClass(value) {
    return isValidNervousClass(value);
  }

  const attendance = ss.getSheetByName("出缺席紀錄");
  const settings = new Map();
  if (attendance && attendance.getLastRow() > 1) {
    attendance.getRange(2, 2, attendance.getLastRow() - 1, 4).getValues().forEach(row => {
      const cls = String(row[0]).trim();
      if (String(row[1]).trim() === nervousAttendanceId() && schoolClass(cls)) settings.set(cls, row);
    });
  }
  settings.forEach((row, cls) => {
    const absent = nervousMembers(row[3]);
    const count = Math.min(35, Math.max(0, Math.floor(Number(row[2]) || 0)));
    for (let i = 1; i <= count; i++) seatEntry(cls, nervousSeat(i));
    absent.forEach(seat => { seatEntry(cls, seat).absent = true; });
  });
  nervousRows(ss.getSheetByName(nervousSheetName("作答紀錄"))).forEach(row => {
    const cls = String(row[1]).trim(), seat = nervousSeat(row[2]), name = String(row[3]).trim();
    if (!schoolClass(cls) || !seat || !name) return;
    const entry = seatEntry(cls, seat);
    const score = scoreOf(row[5]);
    entry.submittedAt = Math.max(entry.submittedAt, nervousSubmissionTime(row[0]) || 0);
    const previous = entry.names.get(name);
    if (!previous || previous.score == null || (score != null && score >= previous.score)) {
      entry.names.set(name, { score, detail: nervousDetail(row[7]) });
    }
  });
  nervousRows(ss.getSheetByName(nervousSheetName("小組作答紀錄"))).forEach(row => {
    const cls = String(row[1]).trim(), group = nervousSeat(row[2]);
    if (!schoolClass(cls) || !group) return;
    const detail = nervousDetail(row[7]);
    const memberSeats = nervousMembers(row[3]);
    const missingInfo = getNervousGroupMissingInfo(detail, memberSeats);
    const savedScore = scoreOf(row[5]);
    // ✅ 若為舊版因缺 1 題而被留空的紀錄，自動重算目前實得分數並補上明確缺漏原因！
    const score = savedScore != null ? savedScore : scoreNervousGroup(detail).score;
    memberSeats.forEach(seat => {
      const entry = seatEntry(cls, seat);
      entry.groups.set(group, {
        score: score,
        complete: missingInfo.complete,
        missingTasks: missingInfo.missingTasks,
        unclaimedMembers: missingInfo.unclaimedMembers,
        tasks: nervousGroupTasks(detail)
      });
      entry.submittedAt = Math.max(entry.submittedAt, nervousSubmissionTime(row[0]) || 0);
    });
  });

  const header = ["最近留存繳交時間","班級","座號","姓名","採計平均","個人最高分","小組成績","組別","狀態","個人作答紀錄","本人負責的小組作答"];
  const rows = Array.from(seats.values()).sort((a,b) => a.cls.localeCompare(b.cls) || a.seat.localeCompare(b.seat)).map(entry => {
    const names = Array.from(entry.names.keys()), groups = Array.from(entry.groups.keys()).sort();
    const individualEntry = names.length === 1 ? entry.names.get(names[0]) : null;
    const groupEntry = groups.length === 1 && names.length <= 1 ? entry.groups.get(groups[0]) : null;
    const individual = individualEntry?.score ?? null;
    const group = groupEntry?.score ?? null;
    const issues = [];
    if (names.length > 1) issues.push("同座號多個姓名");
    if (groups.length > 1) issues.push("組別重複");
    if (entry.absent && (names.length || groups.length)) issues.push("請假／缺號有交卷");
    const average = !issues.length && !entry.absent && individual != null && group != null ? (individual + group) / 2 : "";

    let groupIncompleteNote = "";
    if (groupEntry && groupEntry.complete === false) {
      const parts = [];
      if (groupEntry.missingTasks && groupEntry.missingTasks.length) parts.push("缺：" + groupEntry.missingTasks.join("、"));
      if (groupEntry.unclaimedMembers && groupEntry.unclaimedMembers.length) parts.push("未認領：" + groupEntry.unclaimedMembers.join(","));
      groupIncompleteNote = parts.length ? "（" + parts.join("｜") + "）" : "（尚有漏格）";
    }

    const status = issues.length ? "待核對：" + issues.join("、")
      : entry.absent ? "請假／缺號"
      : (average !== "" && !groupIncompleteNote) ? "已完成"
      : (average !== "" && groupIncompleteNote) ? ("小組未全齊" + groupIncompleteNote)
      : individual == null && group == null ? "待繳"
      : individual == null ? ("待個人作答" + groupIncompleteNote)
      : ("待小組完成" + groupIncompleteNote);
    const submittedAt = entry.submittedAt
      ? Utilities.formatDate(new Date(entry.submittedAt), "Asia/Taipei", "yyyy/MM/dd HH:mm") : "";
    return [submittedAt, entry.cls, entry.seat, names.join("／"), average, individual ?? "", group ?? "", groups.join("／"), status,
      individualEntry ? nervousIndividualAnswers(individualEntry.detail) : "",
      groupEntry ? nervousAssignedAnswers(groupEntry.tasks, entry.seat) : ""];

  });

  const summaryName = nervousTeacherName();
  let summary = ss.getSheetByName(summaryName);
  if (!summary) summary = ss.insertSheet(summaryName, 0);
  if (summary.getRange(1, 1).getValue() !== header[0] || summary.getRange(1, header.length).getValue() !== header[header.length - 1]) {
    const shift = summary.getRange(1, 1).getValue() === "班級" ? 1 : 0;
    const oldFilter = summary.getFilter();
    const oldCriteria = [];
    if (oldFilter) {
      const range = oldFilter.getRange();
      for (let col = range.getColumn(); col <= range.getLastColumn(); col++) {
        const criteria = oldFilter.getColumnFilterCriteria(col);
        if (criteria) oldCriteria.push([col + shift, criteria]);
      }
      oldFilter.remove();
    }
    formatNervousSummary(summary);
    const filter = summary.getRange(1, 1, summary.getMaxRows(), header.length).createFilter();
    oldCriteria.forEach(([col, criteria]) => filter.setColumnFilterCriteria(col, criteria));
  }
  if (rows.length + 1 > summary.getMaxRows()) summary.insertRowsAfter(summary.getMaxRows(), rows.length + 1 - summary.getMaxRows());
  const previousRows = summary.getLastRow();
  summary.getRange(1, 1, rows.length + 1, header.length).setValues([header].concat(rows));
  if (previousRows > rows.length + 1) {
    summary.getRange(rows.length + 2, 1, previousRows - rows.length - 1, header.length).clearContent();
  }
  for (const group of [false, true]) {
    const raw = readNervousRecords(ss, group);
    if (raw && !raw.isSheetHidden()) raw.hideSheet();
  }
}

function formatNervousSummary(sheet) {
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 38);
  sheet.getRange(1, 1, 1, 11).setBackground("#1E3A8A").setFontColor("#FFFFFF").setFontWeight("bold");
  [155, 75, 65, 150, 100, 100, 100, 75, 240, 340, 340].forEach((width, index) => {
    sheet.setColumnWidth(index + 1, width);
  });
  sheet.getRange("A:A").setNumberFormat("@");
  sheet.getRange("B:B").setNumberFormat("0");
  sheet.getRange("C:C").setNumberFormat("@");
  sheet.getRange("E:E").setNumberFormat("0.##");
  sheet.getRange("J:K").setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
}

function nervousIndividualAnswers(detail) {
  const labels = {
    q1_receptor: "關卡1・受器", q1_center: "關卡1・中樞", q1_effector: "關卡1・動器",
    q2_brain_class: "關卡2・腦和脊髓分類", q2_brain_func: "關卡2・腦和脊髓功能",
    q2_nerve_class: "關卡2・腦神經與脊神經分類", q2_nerve_func: "關卡2・腦神經與脊神經功能",
    q2_neu: "關卡2・神經元", p_receptor: "關卡3・受器順序", p_sensory: "關卡3・感覺神經元順序",
    p_brain: "關卡3・大腦順序", p_spine: "關卡3・脊髓順序", p_motor: "關卡3・運動神經元順序",
    q3_not_answer: "關卡3・路徑判斷", q4_reaction_def: "關卡4・反應時間定義",
    q4_diff_variation: "關卡4・變動較大", q4_time_compare: "關卡4・時間比較",
    rulerValues: "關卡4・接尺秒數", q4_rs: "關卡4・圖表推理",
    q5_bio_factor: "關卡5・車距生物因素", q5_phy_factor: "關卡5・車距物理因素",
    q5_distracted_result: "關卡5・分心影響", q5_pedestrian_essay: "關卡5・行人簡答"
  };
  return Object.keys(labels).filter(key => Array.isArray(detail[key]) ? detail[key].length : String(detail[key] ?? "").trim())
    .map(key => labels[key] + "：" + (Array.isArray(detail[key]) ? detail[key].join("、") : detail[key])).join("\n");
}

function nervousAssignedAnswers(tasks, seat) {
  const labels = {
    name: "構造", func: "功能", case: "案例",
    con_center: "意識中樞", ref_center: "反射中樞", con_path: "意識路徑", ref_path: "反射路徑",
    con_time: "意識反應時間", ref_time: "反射反應時間", con_sign: "意識行為意義", ref_sign: "反射意義",
    pull_center: "縮手中樞", pull_order: "縮手順序", pain_center: "感覺中樞", pain_order: "感覺順序",
    t1_dist_calc: "車距計算", t1_dist_reason: "車距說明", t2_alcohol: "酒精影響"
  };
  return Object.keys(tasks).filter(id => tasks[id].seat === seat).map(id => {
    const answers = tasks[id].answers;
    return id + "｜" + Object.keys(answers).map(key => labels[key] + "：" +
      (Array.isArray(answers[key]) ? answers[key].join("、") : answers[key])).join("；");
  }).join("\n");
}

function scoreNervousGroup(detail) {
  // 小組計分 (滿分 100 分)
  let score = 0;
  const breakdownList = [];

  // 【任務一：中樞解剖座標認領 (共 32 分)】
  const correctCenters = {
    A: { name: "大腦", func: "意識與感覺思考運動", case: "中風半身不遂或失語" },
    B: { name: "小腦", func: "協調骨骼肌維持平衡", case: "酒醉走路搖晃步伐不穩" },
    C: { name: "腦幹", func: "心跳呼吸生命中樞", case: "昏迷呼吸停止腦死判定" },
    D: { name: "脊髓", func: "軀幹四肢反射中樞", case: "小兒麻痺或下半身癱瘓" }
  };

  ["A", "B", "C", "D"].forEach(c => {
    if (!detail.centers[c]) return;
    const n = detail.centers[c].name;
    const f = detail.centers[c].func;
    const cs = detail.centers[c].case;
    const cor = correctCenters[c];

    if (n === cor.name && f === cor.func && cs === cor.case) {
      score += 8;
      breakdownList.push(`任務一中樞${c}(${cor.name})全對 (+8)`);
    } else if (n === cor.name && (f === cor.func || cs === cor.case)) {
      score += 5;
      breakdownList.push(`任務一中樞${c}(${cor.name})部分正確 (+5)`);
    }
  });

  // 【任務二：意識行為 vs 反射雙軌模型 (共 32 分)】
  // 表一 (16分)
  let t1Hits = 0;
  if (detail.compare1.con_center === "大腦") t1Hits++;
  if (detail.compare1.ref_center === "脊髓或腦幹") t1Hits++;
  if (detail.compare1.con_path === "較長需經大腦分析") t1Hits++;
  if (detail.compare1.ref_path === "極短不經大腦思考") t1Hits++;
  if (detail.compare1.con_time === "時間長易受分心干擾") t1Hits++;
  if (detail.compare1.ref_time === "極迅速且固定不變") t1Hits++;
  if (detail.compare1.con_sign === "彈性學習因應複雜環境") t1Hits++;
  if (detail.compare1.ref_sign === "緊急防禦爭取生機") t1Hits++;

  score += t1Hits * 2;
  if (t1Hits >= 6) breakdownList.push(`任務二比較表一機制大對決精準 (+${t1Hits*2})`);

  // 表二 (16分)
  if (detail.compare2.pull_center === "脊髓" && detail.compare2.pull_order === "先發生") {
    score += 8; breakdownList.push("縮手反射先發生正確 (+8)");
  }
  if (detail.compare2.pain_center === "大腦" && detail.compare2.pain_order === "後發生") {
    score += 8; breakdownList.push("大腦感到劇痛後發生正確 (+8)");
  }

  // 【任務三：交通安全實況危機模擬與宣言 (共 36 分)】
  if (detail.traffic.t1_dist_calc === "約33公尺") {
    score += 8; breakdownList.push("情境一安全車距計算精準 (+8)");
  }
  const t1Reason = String(detail.traffic.t1_dist_reason || "").trim();
  if (t1Reason.length >= 8) {
    score += 6; breakdownList.push("情境一車距意涵分析完整 (+6)");
  }

  const t2Alc = detail.traffic.t2_alcohol || [];
  const t2Traps = ["增強視力夜視功能", "骨骼鈣質快速結晶硬化"];
  const hasAlcTraps = t2Alc.some(item => t2Traps.includes(item));
  if (t2Alc.includes("麻痺大腦判斷遲鈍") && t2Alc.includes("麻痺小腦步伐不穩") && t2Alc.includes("神經傳導延緩反應時間拉長") && !hasAlcTraps) {
    score += 10; breakdownList.push("情境二酒駕神經毒性機制全對 (+10)");
  } else if (!hasAlcTraps && t2Alc.length >= 2) {
    score += 6; breakdownList.push("情境二酒駕分析部分正確 (+6)");
  }

  // 宣言 (12分)
  const groupTrafficEssay = String(detail.traffic.group_traffic_essay || "").trim();
  const essayWords = ["安全", "車距", "專注", "手機", "觀察", "防禦", "行人", "轉頭", "遵守", "提醒", "減速"];
  const hasTrafficKeywords = essayWords.some(w => groupTrafficEssay.includes(w));
  if (groupTrafficEssay.length >= 25 && hasTrafficKeywords) {
    score += 12; breakdownList.push("情境三防禦性駕駛行動承諾深刻 (+12)");
  } else if (groupTrafficEssay.length >= 8) {
    score += 6; breakdownList.push("情境三行動承諾基本填寫 (+6)");
  }

  score = Math.min(100, score);

  return { score: score, breakdown: breakdownList };
}

// ==================== 跨節課雲端暫存：非破壞欄位合併與即時重算引擎 ====================
var DEFAULT_RULER_VALUES_4_1 = ["0.32", "0.27", "0.23", "0.20", "0.18"];

function isDraftFieldNonEmpty(val, key) {
  if (Array.isArray(val)) {
    if (key === "rulerValues") {
      if (val.length !== 5) return false;
      return JSON.stringify(val.map(function(v) { return String(v).trim(); })) !== JSON.stringify(DEFAULT_RULER_VALUES_4_1);
    }
    return val.length > 0;
  }
  return val !== null && val !== undefined && String(val).trim() !== "";
}

function mergeIndividualDraftDataWithStats(existingObj, incomingObj) {
  var merged = {};
  var preservedCount = 0;
  var base = (existingObj && typeof existingObj === "object") ? existingObj : {};
  var next = (incomingObj && typeof incomingObj === "object") ? incomingObj : {};

  Object.keys(base).forEach(function(k) {
    merged[k] = Array.isArray(base[k]) ? base[k].slice() : base[k];
  });

  Object.keys(next).forEach(function(k) {
    if (k === "class" || k === "seat" || k === "name") {
      if (String(next[k] || "").trim() !== "") {
        merged[k] = next[k];
      }
      return;
    }
    if (k === "rulerValues") {
      if (Array.isArray(next[k]) && next[k].length > 0) {
        var existingCustom = isDraftFieldNonEmpty(merged[k], k);
        var incomingCustom = isDraftFieldNonEmpty(next[k], k);
        if (incomingCustom || !existingCustom) {
          merged[k] = next[k].slice();
        } else {
          preservedCount++;
        }
      }
      return;
    }
    var incomingFilled = isDraftFieldNonEmpty(next[k], k);
    var existingFilled = isDraftFieldNonEmpty(merged[k], k);
    if (incomingFilled) {
      merged[k] = Array.isArray(next[k]) ? next[k].slice() : next[k];
    } else if (existingFilled) {
      preservedCount++;
    } else if (!(k in merged)) {
      merged[k] = next[k];
    }
  });

  return { merged: merged, preservedCount: preservedCount };
}

function mergeIndividualDraftData(existingObj, incomingObj) {
  return mergeIndividualDraftDataWithStats(existingObj, incomingObj).merged;
}

function computeEndocrineIndividualDraftStats(d) {
  d = (d && typeof d === "object") ? d : {};
  var q2Arr = Array.isArray(d.q2_symptoms) ? d.q2_symptoms : [];
  var q3Arr = Array.isArray(d.q3_symptoms) ? d.q3_symptoms : [];
  var q5Arr = Array.isArray(d.q5_functions) ? d.q5_functions : [];
  var q6Arr = Array.isArray(d.q6_cares) ? d.q6_cares : [];
  var essayText = String(d.q7_literacy_essay || "").trim();

  var progressCount = 0;
  if (d.q1_height && d.q1_hormone && d.q1_gland) progressCount++;
  if (q2Arr.length > 0) progressCount++;
  if (d.q3_age && d.q3_hormone && q3Arr.length > 0) progressCount++;
  if (d.q4_location && d.q4_function) progressCount++;
  if (d.q5_hormone && d.q5_location && q5Arr.length > 0) progressCount++;
  if (d.q6_abnormal_hormone && d.q6_lower_hormone && d.q6_lower_convert && d.q6_raise_hormone && d.q6_raise_convert && q6Arr.length > 0) progressCount++;
  if (d.q7_hormone_change && essayText.length >= 5) progressCount++;

  var score = 0;
  var breakdownList = [];
  var q1Height = parseInt(d.q1_height, 10);
  if (q1Height >= 230 && q1Height <= 236) { score += 5; breakdownList.push("Q1巨人身高正確 (+5)"); }
  if (d.q1_hormone === "生長激素") { score += 5; breakdownList.push("Q1生長激素正確 (+5)"); }
  if (d.q1_gland === "腦垂腺") { score += 5; breakdownList.push("Q1腦垂腺正確 (+5)"); }

  var q2Traps = ["身材矮小智力受限", "血糖過高尿液排出", "血鈣過低抽搐"];
  var q2HasTraps = q2Arr.some(function(item) { return q2Traps.indexOf(item) !== -1; });
  var q2CorrectCount = q2Arr.filter(function(item) { return q2Traps.indexOf(item) === -1; }).length;
  if (!q2HasTraps && q2CorrectCount >= 6) { score += 15; breakdownList.push("Q2甲亢特徵精準全對 (+15)"); }
  else if (!q2HasTraps && q2CorrectCount >= 4) { score += 10; breakdownList.push("Q2甲亢特徵辨識良好 (+10)"); }
  else if (!q2HasTraps && q2CorrectCount >= 2) { score += 6; breakdownList.push("Q2甲亢特徵部分正確 (+6)"); }
  else if (q2HasTraps) { score += Math.max(3, q2CorrectCount * 2 - 4); breakdownList.push("Q2勾選含誘答項，部分得分"); }

  var q3Age = parseInt(d.q3_age, 10);
  if (q3Age === 30) { score += 5; breakdownList.push("Q3當時年齡30歲正確 (+5)"); }
  else if (q3Age >= 28 && q3Age <= 32) { score += 3; breakdownList.push("Q3年齡相近採計 (+3)"); }
  if (d.q3_hormone === "甲狀腺素") { score += 5; breakdownList.push("Q3缺乏甲狀腺素正確 (+5)"); }
  var q3HasTraps = q3Arr.indexOf("骨質疏鬆") !== -1 || q3Arr.indexOf("血糖過高") !== -1;
  var q3CorrectCount = q3Arr.filter(function(item) {
    return ["影響生長發育", "智力發展受限", "心智年齡與行為能力受限"].indexOf(item) !== -1;
  }).length;
  if (!q3HasTraps && q3CorrectCount >= 2) { score += 5; breakdownList.push("Q3呆小症特徵精準 (+5)"); }

  if (d.q4_location === "包埋於甲狀腺背側") { score += 7; breakdownList.push("Q4副甲位置正確 (+7)"); }
  if (d.q4_function === "調節血鈣與磷的濃度") { score += 8; breakdownList.push("Q4副甲功能正確 (+8)"); }

  if (d.q5_hormone === "腎上腺素") { score += 4; breakdownList.push("Q5腎上腺素正確 (+4)"); }
  if (d.q5_location === "腎臟上方") { score += 3; breakdownList.push("Q5腎臟上方位置正確 (+3)"); }
  var q5HasTrap = q5Arr.indexOf("腸胃消化吸收加速") !== -1;
  var q5CorrectList = ["心搏加快呼吸急促", "血壓上升", "腸胃蠕動減慢", "血糖升高", "提供更多氧氣與養分"];
  var q5HitCount = q5Arr.filter(function(k) { return q5CorrectList.indexOf(k) !== -1; }).length;
  if (!q5HasTrap && q5HitCount >= 4) { score += 8; breakdownList.push("Q5雙重應急機制精準全對 (+8)"); }
  else if (!q5HasTrap && q5HitCount >= 2) { score += 5; breakdownList.push("Q5應急機制部分正確 (+5)"); }

  if (d.q6_abnormal_hormone === "胰島素") score += 3;
  if (d.q6_lower_hormone === "胰島素" && d.q6_lower_convert === "血糖→肝糖") { score += 4; breakdownList.push("Q6降血糖機制正確 (+4)"); }
  if (d.q6_raise_hormone === "升糖素" && d.q6_raise_convert === "肝糖→血糖") { score += 4; breakdownList.push("Q6升血糖機制正確 (+4)"); }
  if (q6Arr.indexOf("定時服藥/注射") !== -1 && q6Arr.indexOf("控制飲食") !== -1 && q6Arr.indexOf("規律運動") !== -1 && q6Arr.indexOf("多吃高糖食物") === -1) { score += 4; breakdownList.push("Q6照護原則全對 (+4)"); }

  if (d.q7_hormone_change === "雄性激素減少、雌性激素增加") { score += 5; breakdownList.push("Q7性激素消長正確 (+5)"); }
  var empathyKeywords = ["尊重", "包容", "友善", "平常心", "同理", "支持", "傾聽", "陪伴", "正常", "平等"];
  var hasEmpathy = empathyKeywords.some(function(kw) { return essayText.indexOf(kw) !== -1; });
  if (essayText.length >= 10 && hasEmpathy) { score += 5; breakdownList.push("Q7情意素養充分展現 (+5)"); }
  else if (essayText.length >= 5) { score += 3; breakdownList.push("Q7素養簡答基本填寫 (+3)"); }

  return { progressCount: progressCount, previewScore: Math.min(100, score), breakdownList: breakdownList };
}

function computeNervousIndividualDraftStats(d) {
  d = (d && typeof d === "object") ? d : {};
  var q2Neu = Array.isArray(d.q2_neu) ? d.q2_neu : [];
  var q4Rs = Array.isArray(d.q4_rs) ? d.q4_rs : [];
  var essayText = String(d.q5_pedestrian_essay || "").trim();

  var progressCount = 0;
  if (d.q1_receptor && d.q1_center && d.q1_effector) progressCount++;
  if (d.q2_brain_class && d.q2_brain_func && d.q2_nerve_class && d.q2_nerve_func && q2Neu.length > 0) progressCount++;
  if (d.p_receptor && d.p_sensory && d.p_brain && d.p_spine && d.p_motor && d.q3_not_answer) progressCount++;
  if (d.q4_reaction_def && d.q4_diff_variation && d.q4_time_compare && q4Rs.length > 0) progressCount++;
  if (d.q5_bio_factor && d.q5_phy_factor && d.q5_distracted_result && essayText.length >= 5) progressCount++;

  var score = 0;
  var breakdownList = [];

  if (d.q1_receptor === "眼睛") { score += 6; breakdownList.push("Q1受器辨識正確 (+6)"); }
  if (d.q1_center === "大腦") { score += 7; breakdownList.push("Q1大腦中樞判斷正確 (+7)"); }
  if (d.q1_effector === "腳部肌肉") { score += 7; breakdownList.push("Q1動器踩煞車正確 (+7)"); }

  if (d.q2_brain_class === "中樞神經系統" && d.q2_brain_func === "指揮中心整合發布命令") {
    score += 6; breakdownList.push("Q2腦脊髓中樞正確 (+6)");
  }
  if (d.q2_nerve_class === "周圍神經系統" && d.q2_nerve_func === "傳遞訊息往返中樞與身體各部") {
    score += 6; breakdownList.push("Q2腦脊神經周圍正確 (+6)");
  }
  var hasNeuTraps = q2Neu.indexOf("骨質晶體") !== -1 || q2Neu.indexOf("無核紅血球") !== -1;
  if (q2Neu.indexOf("神經細胞") !== -1 && q2Neu.indexOf("細胞體與突起") !== -1 && q2Neu.indexOf("傳遞電訊號") !== -1 && !hasNeuTraps) {
    score += 8; breakdownList.push("Q2神經元特徵全對 (+8)");
  } else if (!hasNeuTraps && q2Neu.length >= 2) {
    score += 4; breakdownList.push("Q2神經元部分正確 (+4)");
  }

  if (
    d.p_receptor === "耳內聽覺受器" &&
    d.p_sensory === "感覺神經元" &&
    d.p_brain === "大腦" &&
    d.p_spine === "脊髓" &&
    d.p_motor === "運動神經元"
  ) {
    score += 12; breakdownList.push("Q3接電話完整路徑全對 (+12)");
  } else {
    var hit = 0;
    if (d.p_receptor === "耳內聽覺受器") hit++;
    if (d.p_sensory === "感覺神經元") hit++;
    if (d.p_brain === "大腦") hit++;
    if (d.p_spine === "脊髓") hit++;
    if (d.p_motor === "運動神經元") hit++;
    if (hit >= 3) { score += hit * 2; breakdownList.push("Q3接電話路徑部分正確 (+" + (hit * 2) + ")"); }
  }
  if (d.q3_not_answer === "訊號止於大腦無下傳手部與脊髓") {
    score += 8; breakdownList.push("Q3不接電話路徑分析精準 (+8)");
  }

  if (d.q4_reaction_def === "刺激經神經傳遞至動器表現反應時間") {
    score += 5; breakdownList.push("Q4反應時間定義正確 (+5)");
  }
  if (d.q4_diff_variation === "接尺反應" && d.q4_time_compare === "大於") {
    score += 7; breakdownList.push("Q4接尺波動大且時間大於反射 (+7)");
  }
  var hasQ4Trap = q4Rs.indexOf("接尺神經傳導速度慢百倍") !== -1;
  if (
    q4Rs.indexOf("接尺屬意識大腦具學習經驗記憶") !== -1 &&
    q4Rs.indexOf("瞳孔反射中樞為腦幹不具意志學習") !== -1 &&
    q4Rs.indexOf("反射路徑極短穩定爭取生機") !== -1 &&
    !hasQ4Trap
  ) {
    score += 8; breakdownList.push("Q4圖表學習推理全對 (+8)");
  } else if (!hasQ4Trap && q4Rs.length >= 2) {
    score += 4; breakdownList.push("Q4圖表推理部分正確 (+4)");
  }

  if (d.q5_bio_factor === "預留神經傳導與反應時間距離" && d.q5_phy_factor === "高速動能與煞車滑行距離") {
    score += 8; breakdownList.push("Q5車距物理與生物雙因素全對 (+8)");
  }
  if (d.q5_distracted_result === "反應距離大幅拉長延誤煞車釀嚴重追撞") {
    score += 6; breakdownList.push("Q5分心反應距離倍增判斷正確 (+6)");
  }
  var pedestrianKeywords = ["受器", "專注", "眼睛", "耳朵", "大腦", "判斷", "手機", "意識", "轉頭", "觀察", "安全", "反應時間"];
  var hasPedKw = pedestrianKeywords.some(function(kw) { return essayText.indexOf(kw) !== -1; });
  if (essayText.length >= 25 && hasPedKw) {
    score += 6; breakdownList.push("Q5行人防禦神經機制簡答深刻 (+6)");
  } else if (essayText.length >= 10) {
    score += 4; breakdownList.push("Q5行人簡答基本填寫 (+4)");
  }

  return { progressCount: progressCount, previewScore: Math.min(100, score), breakdownList: breakdownList };
}

function loadPriorCloudDraftForStudent(ss, sheetId, targetClass, targetName) {
  var merged = {};
  if (!ss || !targetClass || !targetName) return merged;
  var dSheet = ss.getSheetByName("單元" + sheetId + "暫存進度");
  if (!dSheet || dSheet.getLastRow() <= 1) return merged;
  var rows = dSheet.getRange(2, 2, dSheet.getLastRow() - 1, 6).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === targetClass && String(rows[i][2] || "").trim() === targetName) {
      var parsed = {};
      try {
        parsed = typeof rows[i][5] === "string" ? (JSON.parse(rows[i][5]) || {}) : (rows[i][5] || {});
      } catch (e) {
        parsed = {};
      }
      merged = mergeIndividualDraftData(merged, parsed);
    }
  }
  return merged;
}

// ==================== 試算表安全寫入與排序（防 basicFilter 導致 appendRow 靜默漏寫） ====================
function clearSheetFilterSafely(sheet) {
  if (!sheet) return;
  try {
    var f = sheet.getFilter();
    if (f) f.remove();
  } catch (e) {}
}

function safeAppendRows(sheet, rowsArray) {
  if (!sheet || !Array.isArray(rowsArray) || rowsArray.length === 0) return;
  clearSheetFilterSafely(sheet);
  var nextRow = Math.max(1, sheet.getLastRow() + 1);
  var neededLastRow = nextRow + rowsArray.length - 1;
  if (neededLastRow > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), neededLastRow - sheet.getMaxRows());
  }
  sheet.getRange(nextRow, 1, rowsArray.length, rowsArray[0].length).setValues(rowsArray);
  SpreadsheetApp.flush();
}

function safeAppendRow(sheet, rowValues) {
  safeAppendRows(sheet, [rowValues]);
}

function safeSortSheet(sheet, sortSpec) {
  if (!sheet || sheet.getLastRow() <= 2) return;
  clearSheetFilterSafely(sheet);
  try {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).sort(sortSpec);
  } catch (e) {}
}

// ==================== 單元 4-2（內分泌系統）個人＋小組採計平均總表與隱藏原始表 ====================
function endocrineRawSheetName() {
  return "單元4-2原始作答紀錄";
}

function endocrineTeacherName() {
  return "單元4-2作答紀錄";
}

function getEndocrineRawSheet(ss, createIfMissing) {
  var rawName = endocrineRawSheetName();
  var raw = ss.getSheetByName(rawName);
  if (raw) return raw;

  // 若舊版「單元4-2作答紀錄」是 8 欄原始紀錄表（A1 = 時間戳記），無損更名並隱藏為原始表
  var legacy = ss.getSheetByName(endocrineTeacherName());
  if (legacy && String(legacy.getRange("A1").getValue() || "").trim() === "時間戳記") {
    clearSheetFilterSafely(legacy);
    legacy.setName(rawName);
    try { legacy.hideSheet(); } catch (e) {}
    SpreadsheetApp.flush();
    return legacy;
  }

  if (!createIfMissing) return null;
  raw = ss.insertSheet(rawName);
  raw.appendRow(["時間戳記", "班級", "座號", "姓名", "組別/模式", "系統初評分數", "評分明細", "作答詳情 (JSON 原始紀錄)"]);
  formatBioSheet(raw);
  try { raw.hideSheet(); } catch (e) {}
  return raw;
}

function endocrineIndividualAnswers(detail) {
  detail = (detail && typeof detail === "object") ? detail : {};
  var lines = [];
  if (detail._meta && detail._meta.submitCount > 1) {
    var m = detail._meta;
    var histMax = Array.isArray(m.history) ? m.history.reduce(function(mx, h) {
      var hs = Number(h && h.score);
      return Number.isFinite(hs) && hs > mx ? hs : mx;
    }, 0) : 0;
    var bestSc = Math.max(Number(m.firstScore || 0), Number(m.latestScore || 0), histMax);
    lines.push("【歷程紀錄】最高採計 " + bestSc + " 分（首交 " + m.firstScore + " 分｜最新 " + m.latestScore + " 分｜共 " + m.submitCount + " 次）");
  }
  var labels = {
    q1_height: "影片1・巨人身高", q1_hormone: "影片1・激素", q1_gland: "影片1・腺體",
    q2_symptoms: "影片2・甲亢特徵",
    q3_age: "影片3・實際年齡", q3_hormone: "影片3・缺乏激素", q3_symptoms: "影片3・呆小症特徵",
    q4_location: "影片4・副甲位置", q4_function: "影片4・副甲功能",
    q5_hormone: "影片5・緊急激素", q5_location: "影片5・位置", q5_functions: "影片5・應急反應",
    q6_abnormal_hormone: "影片6・異常激素", q6_lower_hormone: "影片6・降血糖激素", q6_lower_convert: "影片6・降血糖轉換",
    q6_raise_hormone: "影片6・升血糖激素", q6_raise_convert: "影片6・升血糖轉換", q6_cares: "影片6・照護原則",
    q7_hormone_change: "影片7・性激素變化", q7_literacy_essay: "影片7・素養簡答"
  };
  Object.keys(labels).forEach(function(key) {
    var v = detail[key];
    var text = Array.isArray(v) ? v.join("、") : String(v == null ? "" : v).trim();
    if (text) lines.push(labels[key] + "：" + text);
  });
  return lines.join("\n");
}

function endocrineAssignedAnswers(detail, seat) {
  detail = (detail && typeof detail === "object") ? detail : {};
  if (detail.manual) return "教師核對學生平板畫面補登成績";
  var tasks = endocrineGroupTasks(detail);
  var labels = {
    name: "腺體", hormone: "激素", disease: "疾病",
    same: "共同點", enz_duct: "酵素導管", hor_duct: "激素導管",
    enz_transport: "酵素運輸", hor_transport: "激素運輸", enz_func: "酵素功能", hor_func: "激素功能",
    trans_endo: "內分泌傳遞", trans_nerv: "神經傳遞", speed_endo: "內分泌速度", speed_nerv: "神經速度",
    scope_endo: "內分泌範圍", scope_nerv: "神經範圍", time_endo: "內分泌時效", time_nerv: "神經時效",
    m1_disease: "疾病", m1_cause: "原因", m1_reason: "判斷依據",
    m2_symptoms: "症狀", m2_diff: "差異",
    m3_symptom: "症狀", m3_calcium_reason: "血鈣說明",
    m4_hormone: "激素", m4_location: "位置", m4_responses: "應急反應",
    m5_disease: "疾病", m5_reason: "判斷依據",
    m6_reason_select: "原因", m6_drug: "藥物",
    group_empathy_essay: "小組情意宣言"
  };
  return Object.keys(tasks).filter(function(id) {
    return tasks[id].seat === seat || id === "M7小組宣言";
  }).map(function(id) {
    var answers = tasks[id].answers;
    return id + "｜" + Object.keys(answers).map(function(key) {
      var val = answers[key];
      return (labels[key] || key) + "：" + (Array.isArray(val) ? val.join("、") : val);
    }).join("；");
  }).join("\n");
}

function updateEndocrineSummary(ss) {
  var rawSheet = getEndocrineRawSheet(ss, false);
  var seats = new Map();
  function seatEntry(cls, seat) {
    var key = cls + "\0" + seat;
    if (!seats.has(key)) seats.set(key, { cls: cls, seat: seat, names: new Map(), groups: new Map(), absent: false, submittedAt: 0 });
    return seats.get(key);
  }
  function scoreOf(value) {
    return value === "" || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  }

  // 出缺席設定
  var attendance = ss.getSheetByName("出缺席紀錄");
  var settings = new Map();
  if (attendance && attendance.getLastRow() > 1) {
    attendance.getRange(2, 2, attendance.getLastRow() - 1, 4).getValues().forEach(function(row) {
      var cls = String(row[0] || "").trim();
      if (String(row[1] || "").trim() === "4-2" && isValidNervousClass(cls)) settings.set(cls, row);
    });
  }
  settings.forEach(function(row, cls) {
    var absent = nervousMembers(row[3]);
    var count = Math.min(35, Math.max(0, Math.floor(Number(row[2]) || 0)));
    for (var i = 1; i <= count; i++) seatEntry(cls, nervousSeat(i));
    absent.forEach(function(seat) { seatEntry(cls, seat).absent = true; });
  });

  // 讀取 4-2 原始作答紀錄（個人＋小組混合表）
  var rawRows = nervousRows(rawSheet);
  rawRows.forEach(function(row) {
    var cls = String(row[1] || "").trim();
    if (!isValidNervousClass(cls)) return;
    var rowMode = String(row[4] || "").trim();
    var detail = nervousDetail(row[7]);
    var isGroupRow = (rowMode === "group" || (detail && detail.groupNum && !detail.seat));
    var tsMs = nervousSubmissionTime(row[0]) || 0;
    var savedScore = scoreOf(row[5]);

    if (isGroupRow) {
      var gNumRaw = parseInt(String((detail && detail.groupNum) || row[2] || "").replace(/^'/, ""), 10);
      var groupNum = (!isNaN(gNumRaw) && gNumRaw > 0) ? String(gNumRaw) : "";
      if (!groupNum) return;
      var memberSeats = nervousMembers((detail && detail.members) || String(row[3] || ""));
      var missingInfo = getEndocrineGroupMissingInfo(detail, memberSeats);
      var gScore = savedScore != null ? savedScore : scoreEndocrineGroup(detail).score;
      memberSeats.forEach(function(seat) {
        var entry = seatEntry(cls, seat);
        entry.groups.set(groupNum, {
          score: gScore,
          complete: missingInfo.complete,
          missingTasks: missingInfo.missingTasks,
          unclaimedMembers: missingInfo.unclaimedMembers,
          detail: detail
        });
        entry.submittedAt = Math.max(entry.submittedAt, tsMs);
      });
    } else {
      var seat = nervousSeat(row[2]);
      var name = String(row[3] || "").trim();
      if (!seat || !name) return;
      var entryI = seatEntry(cls, seat);
      entryI.submittedAt = Math.max(entryI.submittedAt, tsMs);
      // 🏆 4-2 採計最高分：取 F 欄、firstScore、latestScore、history[] 全部最高值
      var bestScore = savedScore;
      var meta42 = detail && detail._meta;
      if (meta42 && typeof meta42 === "object") {
        var scoreCands = [];
        if (savedScore != null) scoreCands.push(savedScore);
        if (Number.isFinite(Number(meta42.firstScore))) scoreCands.push(Number(meta42.firstScore));
        if (Number.isFinite(Number(meta42.latestScore))) scoreCands.push(Number(meta42.latestScore));
        if (Array.isArray(meta42.history)) {
          meta42.history.forEach(function(h) {
            var hs = Number(h && h.score);
            if (Number.isFinite(hs)) scoreCands.push(hs);
          });
        }
        if (scoreCands.length > 0) bestScore = Math.max.apply(null, scoreCands);
      }
      var previous = entryI.names.get(name);
      if (!previous || previous.score == null || (bestScore != null && bestScore > previous.score) || (bestScore === previous.score && tsMs >= previous.tsMs)) {
        entryI.names.set(name, { score: bestScore, detail: detail, tsMs: tsMs });
      }
    }
  });

  var header = ["最近留存繳交時間","班級","座號","姓名","採計平均","個人最高分","小組成績","組別","狀態","個人作答紀錄","本人負責的小組作答"];
  var rows = Array.from(seats.values()).sort(function(a, b) {
    return a.cls.localeCompare(b.cls) || a.seat.localeCompare(b.seat);
  }).map(function(entry) {
    var names = Array.from(entry.names.keys());
    var groups = Array.from(entry.groups.keys()).sort(function(a, b) { return Number(a) - Number(b); });
    var individualEntry = names.length === 1 ? entry.names.get(names[0]) : null;
    var groupEntry = groups.length === 1 && names.length <= 1 ? entry.groups.get(groups[0]) : null;
    var individual = individualEntry ? individualEntry.score : null;
    var group = groupEntry ? groupEntry.score : null;
    var issues = [];
    if (names.length > 1) issues.push("同座號多個姓名");
    if (groups.length > 1) issues.push("組別重複");
    if (entry.absent && (names.length || groups.length)) issues.push("請假／缺號有交卷");
    var average = (!issues.length && !entry.absent && individual != null && group != null) ? (individual + group) / 2 : "";

    var groupIncompleteNote = "";
    if (groupEntry && groupEntry.complete === false) {
      var parts = [];
      if (groupEntry.missingTasks && groupEntry.missingTasks.length) parts.push("缺：" + groupEntry.missingTasks.join("、"));
      if (groupEntry.unclaimedMembers && groupEntry.unclaimedMembers.length) parts.push("未認領：" + groupEntry.unclaimedMembers.join(","));
      groupIncompleteNote = parts.length ? "（" + parts.join("｜") + "）" : "（尚有漏格）";
    }

    var status = issues.length ? "待核對：" + issues.join("、")
      : entry.absent ? "請假／缺號"
      : (average !== "" && !groupIncompleteNote) ? "已完成"
      : (average !== "" && groupIncompleteNote) ? ("小組未全齊" + groupIncompleteNote)
      : (individual == null && group == null) ? "待繳"
      : individual == null ? ("待個人作答" + groupIncompleteNote)
      : ("待小組完成" + groupIncompleteNote);
    var submittedAt = entry.submittedAt
      ? Utilities.formatDate(new Date(entry.submittedAt), "Asia/Taipei", "yyyy/MM/dd HH:mm") : "";

    return [
      submittedAt, entry.cls, entry.seat, names.join("／"), average,
      individual != null ? individual : "", group != null ? group : "",
      groups.join("／"), status,
      individualEntry ? endocrineIndividualAnswers(individualEntry.detail) : "",
      groupEntry ? endocrineAssignedAnswers(groupEntry.detail, entry.seat) : ""
    ];
  });

  var summaryName = endocrineTeacherName();
  var summary = ss.getSheetByName(summaryName);
  if (!summary) {
    summary = ss.insertSheet(summaryName, 1);
  }
  var needsFormat = (summary.getRange(1, 1).getValue() !== header[0] || summary.getRange(1, header.length).getValue() !== header[header.length - 1]);
  if (needsFormat) {
    var oldFilter = summary.getFilter();
    var oldCriteria = [];
    if (oldFilter) {
      var fRange = oldFilter.getRange();
      for (var col = fRange.getColumn(); col <= fRange.getLastColumn(); col++) {
        var crit = oldFilter.getColumnFilterCriteria(col);
        if (crit) oldCriteria.push([col, crit]);
      }
      oldFilter.remove();
    }
    formatNervousSummary(summary);
    try {
      var newFilter = summary.getRange(1, 1, Math.max(2, rows.length + 1), header.length).createFilter();
      oldCriteria.forEach(function(pair) { newFilter.setColumnFilterCriteria(pair[0], pair[1]); });
    } catch (e) {}
  }

  if (rows.length + 1 > summary.getMaxRows()) {
    summary.insertRowsAfter(summary.getMaxRows(), rows.length + 1 - summary.getMaxRows());
  }
  var previousRows = summary.getLastRow();
  summary.getRange(1, 1, rows.length + 1, header.length).setValues([header].concat(rows));
  if (previousRows > rows.length + 1) {
    summary.getRange(rows.length + 2, 1, previousRows - rows.length - 1, header.length).clearContent();
  }
  if (rawSheet && !rawSheet.isSheetHidden()) {
    try { rawSheet.hideSheet(); } catch (e) {}
  }
}

function refreshEndocrineSummary() {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    updateEndocrineSummary(ss);
    SpreadsheetApp.flush();
    ss.toast("已更新單元 4-2 成績總覽表（個人＋小組採計平均）！", "📊 更新完成", 5);
  } finally {
    lock.releaseLock();
  }
}