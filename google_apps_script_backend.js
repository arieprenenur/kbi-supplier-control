/**
 * ============================================================================
 * PT. KYORAKU BLOWMOLDING INDONESIA (KBI)
 * SUPPLIER PORTAL & WAREHOUSE RECEIVING SYSTEM — GOOGLE APPS SCRIPT BACKEND
 * ============================================================================
 * Routing URL:
 *   - Default URL (.../exec)          -> Supplier.html (Isolated Supplier Portal)
 *   - Internal URL (.../exec?page=kbi)-> Index.html (PPC, MasterPart, WH Receiving, Admin)
 *
 * Developed by Mas_Arie | © 2026 Internal System Administrasi Logistic KBI
 */

const FIXED_DOC_NO_REV = 'KBI/PR/QA/011-95/Rev.06';
const KBI_SUPPLIER_PORTAL_URL = 'https://kbi-supplier-control.vercel.app/';

/**
 * Entry point Web App GAS (Dual-HTML Isolation Router)
 */
function doGet(e) {
  const page = (e && e.parameter && e.parameter.page) ? String(e.parameter.page).toLowerCase() : '';
  if (page === 'kbi') {
    return HtmlService.createTemplateFromFile('Index')
      .evaluate()
      .setTitle('Internal KBI Control & Receiving System')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=5.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  return HtmlService.createTemplateFromFile('Supplier')
    .evaluate()
    .setTitle('Portal Supplier — PT. Kyoraku Blowmolding Indonesia')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=5.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  const expectedSecret = PropertiesService.getScriptProperties().getProperty('VERCEL_API_SECRET');
  if (!expectedSecret) {
    return apiJson_({ success: false, message: 'VERCEL_API_SECRET belum dikonfigurasi.' });
  }

  let request;
  try {
    request = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (error) {
    return apiJson_({ success: false, message: 'Request API tidak valid.' });
  }
  if (!request || typeof request !== 'object' || request.serverSecret !== expectedSecret) {
    return apiJson_({ success: false, message: 'Akses API ditolak.' });
  }

  const actions = {
    loginUser,
    loginSupplier,
    logoutSession,
    getAllPortalData,
    getSupplierOrders,
    saveNewDN,
    sendSupplierEmailNotif,
    saveMasterPart,
    deleteMasterPart,
    processWhScan,
    saveSupplierPIC,
    addNewUser
  };
  if (!Object.prototype.hasOwnProperty.call(actions, request.action)) {
    return apiJson_({ success: false, message: 'Aksi API tidak dikenal.' });
  }
  const handler = actions[request.action];

  try {
    return apiJson_(handler(request.payload || {}));
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    return apiJson_({
      success: false,
      authError: message.indexOf('SESSION_REQUIRED:') === 0,
      message: message.replace(/^SESSION_REQUIRED:\s*/, '')
    });
  }
}

function apiJson_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function issueSession_(user) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const session = {
    userId: String(user.User_ID || ''),
    username: String(user.Username || ''),
    role: String(user.Role || '').toUpperCase(),
    supplierCode: String(user.Supplier_Code || '').toUpperCase()
  };
  CacheService.getScriptCache().put(`KBI_SESSION_${token}`, JSON.stringify(session), 21600);
  return token;
}

function requireSession_(payload, allowedRoles) {
  const token = String((payload && payload.sessionToken) || '').trim();
  const cache = CacheService.getScriptCache();
  const storedSession = token ? cache.get(`KBI_SESSION_${token}`) : null;
  if (!storedSession) {
    throw new Error('SESSION_REQUIRED: Sesi berakhir. Silakan login kembali.');
  }

  const session = JSON.parse(storedSession);
  const users = sheetToObjects_(getActiveDB_().getSheetByName('Users'));
  const user = users.find((entry) =>
    String(entry.User_ID || '') === session.userId &&
    String(entry.Status || '').toUpperCase() === 'ACTIVE' &&
    String(entry.Role || '').toUpperCase() === session.role
  );
  if (!user) {
    cache.remove(`KBI_SESSION_${token}`);
    throw new Error('SESSION_REQUIRED: Akun tidak aktif. Silakan login kembali.');
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    throw new Error('Akun tidak memiliki izin untuk tindakan ini.');
  }
  return {
    User_ID: user.User_ID,
    Username: user.Username,
    Nama_Lengkap: user.Nama_Lengkap,
    Role: session.role,
    Supplier_Code: session.supplierCode
  };
}

function logoutSession(payload) {
  const token = String((payload && payload.sessionToken) || '').trim();
  if (token) CacheService.getScriptCache().remove(`KBI_SESSION_${token}`);
  return { success: true };
}

/**
 * Helper: Format waktu sekarang ke Zona Waktu WIB (Asia/Jakarta, dd mmm yyyy HH:mm WIB)
 */
function getNowWIB_() {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const now = new Date();
  const dd = Utilities.formatDate(now, 'Asia/Jakarta', 'dd');
  const mmIdx = parseInt(Utilities.formatDate(now, 'Asia/Jakarta', 'MM'), 10) - 1;
  const yyyy = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy');
  const hhmm = Utilities.formatDate(now, 'Asia/Jakarta', 'HH:mm');
  return `${dd} ${months[mmIdx]} ${yyyy} ${hhmm} WIB`;
}

/**
 * Helper: Mendapatkan Spreadsheet aktif secara otomatis (Container-bound)
 */
function getActiveDB_() {
  const props = PropertiesService.getScriptProperties();
  const configuredId = props.getProperty('DATABASE_SPREADSHEET_ID');
  if (configuredId) {
    return SpreadsheetApp.openById(configuredId);
  }

  const activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!activeSpreadsheet) {
    throw new Error('Spreadsheet database belum dikonfigurasi. Buka spreadsheet KBI, lalu jalankan setupDatabase_() dari Apps Script yang terikat ke spreadsheet tersebut.');
  }
  return activeSpreadsheet;
}

/**
 * ============================================================================
 * SETUP DATABASE OTOMATIS (JALANKAN SEKALI DARI EDITOR GAS)
 * Membuat 6 Sheet: Users, DB_Suppliers, DB_MasterPart, Orders_DN, Order_Items, Kanban_List
 * ============================================================================
 */
function setupDatabase_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('setupDatabase_() harus dijalankan dari Apps Script yang terikat ke spreadsheet database KBI.');
  }
  PropertiesService.getScriptProperties().setProperty('DATABASE_SPREADSHEET_ID', ss.getId());

  const schema = {
    Users: ['User_ID', 'Username', 'Password', 'Nama_Lengkap', 'Role', 'Supplier_Code', 'Status'],
    DB_Suppliers: ['Supplier_Code', 'Supplier_Name', 'PIC_Name', 'PIC_Email', 'PIC_WA', 'Address'],
    DB_MasterPart: ['Inv_ID_KBI', 'Part_No', 'Part_Name', 'Model_Project', 'Characteristic', 'Customer_ID', 'Supplier_Code', 'Std_Qty_Box', 'Doc_No_Rev'],
    Orders_DN: ['DN_No', 'Supplier_Code', 'Supplier_Name', 'Supplier_Address', 'Date_Issued', 'Delivery_Date', 'ETA', 'Cycle', 'Order_Type', 'Total_Item', 'Total_Box', 'Scanned_Box', 'Status', 'Uploaded_By', 'Uploaded_At', 'Closed_At'],
    Order_Items: ['Item_Row_ID', 'DN_No', 'Project', 'Part_No', 'Inv_ID_KBI', 'Part_Name', 'Customer_ID', 'Characteristic', 'Lot_Size', 'Total_Box', 'Total_Qty', 'PO_Remarks'],
    Kanban_List: ['Kanban_Serial', 'DN_No', 'Supplier_Code', 'Supplier_Name', 'Project', 'Part_No', 'Inv_ID_KBI', 'Part_Name', 'Customer_ID', 'Characteristic', 'Doc_No_Rev', 'Box_No', 'Qty_Per_Box', 'PO_Remarks', 'Delivery_Date', 'Scan_Status', 'Scanned_By', 'Scanned_At']
  };

  Object.keys(schema).forEach((sheetName) => {
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
    }
    if (sh.getLastRow() === 0) {
      sh.appendRow(schema[sheetName]);
      sh.getRange(1, 1, 1, schema[sheetName].length)
        .setFontWeight('bold')
        .setBackground('#0F172A')
        .setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
    }
  });

  // Seed Default Users (Internal KBI + 10 Suppliers) jika masih kosong
  const userSheet = ss.getSheetByName('Users');
  if (userSheet.getLastRow() === 1) {
    const defaultUsers = [
      ['USR-01', 'admin', 'admin2026', 'Super Admin Logistic KBI', 'SUPERADMIN', '', 'ACTIVE'],
      ['USR-02', 'ppc', 'kbi2026', 'PPC Control PT. KBI', 'PPC', '', 'ACTIVE'],
      ['USR-03', 'wh', 'wh2026', 'Warehouse Receiving KBI', 'WH', '', 'ACTIVE'],
      ['SUP-03', 'S003', 'opuco2026', 'PT. OPUCO INDONESIA', 'SUPPLIER', 'S003', 'ACTIVE'],
      ['SUP-04', 'S004', 'sanoh2026', 'PT. SANOH INDONESIA', 'SUPPLIER', 'S004', 'ACTIVE'],
      ['SUP-05', 'S005', 'inoac2026', 'PT. IRC INOAC INDONESIA', 'SUPPLIER', 'S005', 'ACTIVE'],
      ['SUP-06', 'S006', 'hilex2026', 'PT. HI-LEX INDONESIA', 'SUPPLIER', 'S006', 'ACTIVE'],
      ['SUP-07', 'S007', 'sugity2026', 'PT. SUGITY CREATIVES', 'SUPPLIER', 'S007', 'ACTIVE'],
      ['SUP-08', 'S008', 'denso2026', 'PT. DENSO INDONESIA', 'SUPPLIER', 'S008', 'ACTIVE'],
      ['SUP-09', 'S009', 'aisin2026', 'PT. AISIN INDONESIA', 'SUPPLIER', 'S009', 'ACTIVE'],
      ['SUP-10', 'S010', 'toyoda2026', 'PT. TOYODA GOSEI INDONESIA', 'SUPPLIER', 'S010', 'ACTIVE'],
      ['SUP-11', 'S011', 'kyb2026', 'PT. KAYABA INDONESIA', 'SUPPLIER', 'S011', 'ACTIVE'],
      ['SUP-12', 'S012', 'astra2026', 'PT. ASTRA OTOPARTS TBK', 'SUPPLIER', 'S012', 'ACTIVE']
    ];
    userSheet.getRange(2, 1, defaultUsers.length, defaultUsers[0].length).setValues(defaultUsers);
  }

  // Seed Default DB_Suppliers PIC Contacts
  const supSheet = ss.getSheetByName('DB_Suppliers');
  if (supSheet.getLastRow() === 1) {
    const defaultSuppliers = [
      ['S003', 'PT. OPUCO INDONESIA', 'Bp. Junaedi', 'ppic.opuco@example.com', '6281288001003', 'Lippo Industrial Estate Jl. Kenari Blok G1A No.2 Delta Silikon 5 CIBITUNG-BEKASI 17520'],
      ['S004', 'PT. SANOH INDONESIA', 'Ibu Rina', 'delivery.sanoh@example.com', '6281288001004', 'Jl. Inti II Blok C4 No.10 Kawasan Industri Hyundai Cikarang Bekasi'],
      ['S005', 'PT. IRC INOAC INDONESIA', 'Bp. Hendra', 'ppic.inoac@example.com', '6281288001005', 'Jl. Raya Serang Km. 12 Tangerang'],
      ['S006', 'PT. HI-LEX INDONESIA', 'Bp. Budi', 'ppc.hilex@example.com', '6281288001006', 'Kawasan Industri MM2100 Cikarang Barat'],
      ['S007', 'PT. SUGITY CREATIVES', 'Ibu Sari', 'delivery.sugity@example.com', '6281288001007', 'Kawasan Industri MM2100 Cibitung Bekasi'],
      ['S008', 'PT. DENSO INDONESIA', 'Bp. Agus', 'ppic.denso@example.com', '6281288001008', 'Jl. Kalimantan Blok E1-2 MM2100 Cikarang'],
      ['S009', 'PT. AISIN INDONESIA', 'Bp. Dedi', 'ppc.aisin@example.com', '6281288001009', 'Ejip Industrial Park Plot 5J Cikarang Selatan'],
      ['S010', 'PT. TOYODA GOSEI INDONESIA', 'Ibu Maya', 'ppic.tg@example.com', '6281288001010', 'Kawasan Industri KIIC Karawang'],
      ['S011', 'PT. KAYABA INDONESIA', 'Bp. Eko', 'delivery.kyb@example.com', '6281288001011', 'Jl. Jawa Blok II No.4 MM2100 Cikarang'],
      ['S012', 'PT. ASTRA OTOPARTS TBK', 'Bp. Wahyu', 'ppic.aop@example.com', '6281288001012', 'Jl. Raya Pegangsaan Dua Km. 2.2 Jakarta']
    ];
    supSheet.getRange(2, 1, defaultSuppliers.length, defaultSuppliers[0].length).setValues(defaultSuppliers);
  }

  // Seed Default DB_MasterPart
  const mpSheet = ss.getSheetByName('DB_MasterPart');
  if (mpSheet.getLastRow() === 1) {
    const defaultParts = [
      ['500602', '13765-61300', 'PIPE AIR CLEANER SUCTION', 'YLO', '', 'SZ-0112', 'S003', 15, FIXED_DOC_NO_REV],
      ['500603', '13870-60K00', 'PIPE COMP AIR CLNR INLET', 'YLO', '', 'SZ-0112', 'S003', 4, FIXED_DOC_NO_REV],
      ['500604', '13875-60K00', 'PIPE COMP AIR CLNR INLET NO2', 'YLO', '', 'SZ-0112', 'S003', 6, FIXED_DOC_NO_REV],
      ['500605', '74621-61300', 'DUCT CENTER VENT/R', 'YLO', '', 'SZ-0112', 'S003', 8, FIXED_DOC_NO_REV],
      ['500053', '51451-BZ040', 'COVER ,ENGINE UNDER,CTR (M)', 'D40D', '', 'GT-0253', 'S003', 15, FIXED_DOC_NO_REV],
      ['500812', '77201-BZ110', 'TUBE ASSY FUEL MAIN', 'D40D', 'HEAT SHIELD', 'GT-0253', 'S004', 10, FIXED_DOC_NO_REV]
    ];
    mpSheet.getRange(2, 1, defaultParts.length, defaultParts[0].length).setValues(defaultParts);
  }

  // Inisialisasi counter 5-digit sequence QR di PropertiesService
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('QR_SEQUENCE_COUNTER')) {
    props.setProperty('QR_SEQUENCE_COUNTER', '0');
  }

  return 'Setup Database PT. KBI berhasil dijalankan!';
}

/**
 * Helper: Konversi seluruh isi sheet menjadi array of objects
 */
function sheetToObjects_(sheet) {
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  return data.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, idx) => {
      let val = row[idx];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd');
      }
      obj[h] = val;
    });
    return obj;
  });
}

/**
 * ============================================================================
 * 1. AUTHENTICATION HANDLERS (INTERNAL KBI vs SUPPLIER ISOLATION)
 * ============================================================================
 */
function loginUser(payload) {
  const ss = getActiveDB_();
  const usersSheet = ss.getSheetByName('Users');
  if (!usersSheet) {
    throw new Error('Sheet "Users" tidak ditemukan. Jalankan setupDatabase_() pada spreadsheet database KBI.');
  }
  const users = sheetToObjects_(usersSheet);
  const uname = String(payload.username || '').trim().toLowerCase();
  const pass = String(payload.password || '');

  const found = users.find(
    (u) =>
      String(u.Username).trim().toLowerCase() === uname &&
      String(u.Password) === pass &&
      String(u.Status).toUpperCase() === 'ACTIVE' &&
      String(u.Role).toUpperCase() !== 'SUPPLIER'
  );

  if (!found) {
    return {
      success: false,
      message: 'Username/Password salah atau akun ini adalah akun Supplier (gunakan URL Portal Supplier).'
    };
  }

  delete found.Password;
  return { success: true, user: found, sessionToken: issueSession_(found) };
}

function loginSupplier(payload) {
  const ss = getActiveDB_();
  const users = sheetToObjects_(ss.getSheetByName('Users'));
  const uname = String(payload.username || '').trim().toLowerCase();
  const pass = String(payload.password || '');

  const found = users.find(
    (u) =>
      String(u.Username).trim().toLowerCase() === uname &&
      String(u.Password) === pass &&
      String(u.Status).toUpperCase() === 'ACTIVE' &&
      String(u.Role).toUpperCase() === 'SUPPLIER'
  );

  if (!found) {
    return { success: false, message: 'Kode Supplier atau Password tidak valid!' };
  }

  delete found.Password;
  return { success: true, user: found, sessionToken: issueSession_(found) };
}

/**
 * ============================================================================
 * 2. DATA FETCHERS (INTERNAL FULL vs SUPPLIER STRICTLY SCOPED)
 * ============================================================================
 */
function getAllPortalData(payload) {
  requireSession_(payload, ['PPC', 'WH', 'SUPERADMIN']);
  const ss = getActiveDB_();
  const users = sheetToObjects_(ss.getSheetByName('Users')).map((u) => {
    delete u.Password;
    return u;
  });

  return {
    success: true,
    orders: sheetToObjects_(ss.getSheetByName('Orders_DN')).reverse(),
    items: sheetToObjects_(ss.getSheetByName('Order_Items')),
    kanbans: sheetToObjects_(ss.getSheetByName('Kanban_List')),
    masterParts: sheetToObjects_(ss.getSheetByName('DB_MasterPart')),
    suppliers: sheetToObjects_(ss.getSheetByName('DB_Suppliers')),
    users: users
  };
}

function getSupplierOrders(payload) {
  const sessionUser = requireSession_(payload, ['SUPPLIER']);
  const supCode = String(payload.supplierCode || '').trim().toUpperCase();
  if (!supCode || supCode !== sessionUser.Supplier_Code) {
    return { success: false, message: 'Akses supplier tidak sesuai dengan akun yang sedang login.' };
  }

  const ss = getActiveDB_();
  const allOrders = sheetToObjects_(ss.getSheetByName('Orders_DN')).reverse();
  const myOrders = allOrders.filter((o) => String(o.Supplier_Code).toUpperCase() === supCode);
  const myDnSet = {};
  myOrders.forEach((o) => { myDnSet[o.DN_No] = true; });

  const myItems = sheetToObjects_(ss.getSheetByName('Order_Items')).filter((i) => myDnSet[i.DN_No]);
  const myKanbans = sheetToObjects_(ss.getSheetByName('Kanban_List')).filter(
    (k) => String(k.Supplier_Code).toUpperCase() === supCode
  );

  return {
    success: true,
    orders: myOrders,
    items: myItems,
    kanbans: myKanbans
  };
}

/**
 * ============================================================================
 * 3. PUBLISH DELIVERY NOTE & GENERATE KANBAN QR
 * ============================================================================
 */
function saveNewDN(payload) {
  requireSession_(payload, ['PPC', 'SUPERADMIN']);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getActiveDB_();
    const header = payload.header;
    const items = Array.isArray(payload.items) ? payload.items : [];
    const uploadedBy = payload.uploadedBy || 'PPC KBI';

    if (!header || !header.DN_No || !header.Supplier_Code) {
      return { success: false, message: 'Nomor DN dan Kode Supplier wajib diisi.' };
    }
    const deliveryDate = String(header.Delivery_Date || '').trim();
    const parsedDeliveryDate = new Date(`${deliveryDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
        !Number.isFinite(parsedDeliveryDate.getTime()) ||
        parsedDeliveryDate.toISOString().slice(0, 10) !== deliveryDate) {
      return { success: false, message: 'Tanggal delivery wajib diisi dengan tanggal yang valid.' };
    }
    if (!items.length) {
      return { success: false, message: 'Minimal satu item wajib diisi.' };
    }
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i] || {};
      const lot = Number(item.Lot_Size);
      const totalQty = Number(item.Total_Qty);
      if (!String(item.Inv_ID_KBI || '').replace(/\D/g, '') || !String(item.Part_No || '').trim()) {
        return { success: false, message: `Item ${i + 1}: Inv ID KBI dan Part No wajib diisi.` };
      }
      if (!Number.isInteger(lot) || lot <= 0 || !Number.isInteger(totalQty) || totalQty <= 0) {
        return { success: false, message: `Item ${i + 1}: Lot/Box dan Total Qty harus bilangan bulat lebih dari nol.` };
      }
    }

    const dnNo = String(header.DN_No).trim();
    const supCode = String(header.Supplier_Code).trim().toUpperCase();
    const supName = String(header.Supplier_Name || supCode).trim().toUpperCase();

    // Lookup Alamat Supplier dari DB_Suppliers
    const suppliers = sheetToObjects_(ss.getSheetByName('DB_Suppliers'));
    const supRecord = suppliers.find((s) => String(s.Supplier_Code).toUpperCase() === supCode);
    const supAddress = (supRecord && supRecord.Address) ? supRecord.Address : (header.Supplier_Address || '');

    // Hitung sequence 5-digit berkelanjutan
    const props = PropertiesService.getScriptProperties();
    let seqCounter = parseInt(props.getProperty('QR_SEQUENCE_COUNTER') || '0', 10);
    const dateCompact = deliveryDate.replace(/-/g, '').slice(2, 8); // YYMMDD

    const itemRows = [];
    const kanbanRows = [];

    items.forEach((it, idx) => {
      const invClean = String(it.Inv_ID_KBI).replace(/\D/g, '').padStart(6, '0').slice(0, 6);
      const lot = Number(it.Lot_Size);
      const totalQty = Number(it.Total_Qty);
      const numBoxes = Math.max(1, Math.ceil(totalQty / lot));
      let remainingQty = totalQty;

      itemRows.push([
        `ITM-${Date.now()}-${idx + 1}`,
        dnNo,
        String(it.Project || 'YLO').toUpperCase(),
        String(it.Part_No || '').toUpperCase(),
        invClean,
        String(it.Part_Name || '').toUpperCase(),
        String(it.Customer_ID || supCode).toUpperCase(),
        String(it.Characteristic || '').toUpperCase(),
        lot,
        Math.round((totalQty / lot) * 1000) / 1000,
        totalQty,
        String(it.PO_Remarks || '-')
      ]);

      for (let b = 1; b <= numBoxes; b++) {
        const boxQty = remainingQty >= lot ? lot : remainingQty;
        remainingQty -= boxQty;
        seqCounter += 1;
        const seq5 = String(seqCounter).padStart(5, '0');
        const serial17 = `${invClean}${dateCompact}${seq5}`;

        kanbanRows.push([
          serial17,
          dnNo,
          supCode,
          supName,
          String(it.Project || 'YLO').toUpperCase(),
          String(it.Part_No || '').toUpperCase(),
          invClean,
          String(it.Part_Name || '').toUpperCase(),
          String(it.Customer_ID || supCode).toUpperCase(),
          String(it.Characteristic || '').toUpperCase(),
          FIXED_DOC_NO_REV,
          `${b} of ${numBoxes}`,
          boxQty,
          String(it.PO_Remarks || '-'),
          header.Delivery_Date,
          'UNSCANNED',
          '',
          ''
        ]);
      }
    });

    // Replace a matching DN only after the new payload has passed validation.
    deleteRowsByColumnValue_(ss.getSheetByName('Orders_DN'), 1, dnNo);
    deleteRowsByColumnValue_(ss.getSheetByName('Order_Items'), 2, dnNo);
    deleteRowsByColumnValue_(ss.getSheetByName('Kanban_List'), 2, dnNo);
    props.setProperty('QR_SEQUENCE_COUNTER', String(seqCounter));

    const uploadedAt = getNowWIB_();
    const orderRow = [
      dnNo,
      supCode,
      supName,
      supAddress,
      header.Date_Issued,
      header.Delivery_Date,
      header.ETA || 'JAM 08.00-19.00 WIB',
      header.Cycle || 'CYCLE 1',
      header.Order_Type || 'REGULER',
      items.length,
      kanbanRows.length,
      0,
      'OPEN',
      uploadedBy,
      uploadedAt,
      ''
    ];

    ss.getSheetByName('Orders_DN').appendRow(orderRow);
    if (itemRows.length) {
      const itSheet = ss.getSheetByName('Order_Items');
      itSheet.getRange(itSheet.getLastRow() + 1, 1, itemRows.length, itemRows[0].length).setValues(itemRows);
    }
    if (kanbanRows.length) {
      const kbSheet = ss.getSheetByName('Kanban_List');
      kbSheet.getRange(kbSheet.getLastRow() + 1, 1, kanbanRows.length, kanbanRows[0].length).setValues(kanbanRows);
    }

    return {
      success: true,
      message: `DN ${dnNo} berhasil diterbitkan (${kanbanRows.length} Kanban QR)!`,
      order: {
        DN_No: dnNo,
        Supplier_Code: supCode,
        Supplier_Name: supName,
        Date_Issued: header.Date_Issued,
        Delivery_Date: header.Delivery_Date,
        ETA: header.ETA || 'JAM 08.00-19.00 WIB',
        Cycle: header.Cycle || 'CYCLE 1',
        Total_Box: kanbanRows.length,
        Status: 'OPEN'
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function deleteRowsByColumnValue_(sheet, colIndex1Based, targetVal) {
  const data = sheet.getDataRange().getValues();
  for (let r = data.length; r >= 2; r--) {
    if (String(data[r - 1][colIndex1Based - 1]) === String(targetVal)) {
      sheet.deleteRow(r);
    }
  }
}

/**
 * ============================================================================
 * 4. EMAIL NOTIFICATION TO SUPPLIER PIC (MailApp.sendEmail)
 * ============================================================================
 */
function sendSupplierEmailNotif(payload) {
  requireSession_(payload, ['PPC', 'SUPERADMIN']);
  const dnNo = String(payload.dnNo || '').trim();
  if (!dnNo) return { success: false, message: 'Nomor DN kosong.' };

  const ss = getActiveDB_();
  const orders = sheetToObjects_(ss.getSheetByName('Orders_DN'));
  const order = orders.find((o) => o.DN_No === dnNo);
  if (!order) return { success: false, message: `DN ${dnNo} tidak ditemukan.` };

  const suppliers = sheetToObjects_(ss.getSheetByName('DB_Suppliers'));
  const pic = suppliers.find((s) => String(s.Supplier_Code).toUpperCase() === String(order.Supplier_Code).toUpperCase());
  if (!pic || !pic.PIC_Email) {
    return { success: false, message: `Alamat email PIC untuk supplier ${order.Supplier_Code} belum diisi di DB_Suppliers.` };
  }

  const items = sheetToObjects_(ss.getSheetByName('Order_Items')).filter((i) => i.DN_No === dnNo);
  const webAppUrl = KBI_SUPPLIER_PORTAL_URL;

  const itemHtmlRows = items
    .map(
      (it, i) =>
        `<tr>
          <td style="border:1px solid #CBD5E1; padding:6px; text-align:center;">${i + 1}</td>
          <td style="border:1px solid #CBD5E1; padding:6px;"><strong>${it.Part_No}</strong></td>
          <td style="border:1px solid #CBD5E1; padding:6px;">${it.Part_Name}</td>
          <td style="border:1px solid #CBD5E1; padding:6px; text-align:center;">${it.Total_Box} Box</td>
          <td style="border:1px solid #CBD5E1; padding:6px; text-align:center;"><strong>${it.Total_Qty} PCS</strong></td>
        </tr>`
    )
    .join('');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif; color:#0F172A; max-width:640px; border:1px solid #E2E8F0; border-radius:12px; overflow:hidden;">
      <div style="background:#0F172A; color:#FFFFFF; padding:18px 24px;">
        <h2 style="margin:0; font-size:16px;">PT. KYORAKU BLOWMOLDING INDONESIA</h2>
        <p style="margin:4px 0 0 0; font-size:12px; color:#93C5FD;">Notifikasi Order Delivery Note (DN) & Kanban</p>
      </div>
      <div style="padding:20px 24px; font-size:13px; line-height:1.5;">
        <p>Yth. <strong>${pic.PIC_Name}</strong> (${order.Supplier_Name}),</p>
        <p>PPC PT. Kyoraku Blowmolding Indonesia telah menerbitkan order pengiriman baru dengan rincian berikut:</p>
        <table style="width:100%; border-collapse:collapse; margin-bottom:16px; font-size:12px;">
          <tr><td style="padding:4px 0; width:150px;"><strong>Nomor DN</strong></td><td>: ${order.DN_No}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Kode Supplier</strong></td><td>: ${order.Supplier_Code}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Delivery Date</strong></td><td>: <strong>${order.Delivery_Date}</strong> (${order.Cycle} / ${order.ETA})</td></tr>
          <tr><td style="padding:4px 0;"><strong>Total Kanban</strong></td><td>: ${order.Total_Box} Box</td></tr>
        </table>

        <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:18px;">
          <thead>
            <tr style="background:#F1F5F9;">
              <th style="border:1px solid #CBD5E1; padding:6px;">No</th>
              <th style="border:1px solid #CBD5E1; padding:6px; text-align:left;">Part No</th>
              <th style="border:1px solid #CBD5E1; padding:6px; text-align:left;">Part Name</th>
              <th style="border:1px solid #CBD5E1; padding:6px;">Box</th>
              <th style="border:1px solid #CBD5E1; padding:6px;">Total Qty</th>
            </tr>
          </thead>
          <tbody>${itemHtmlRows}</tbody>
        </table>

        <p style="background:#F8FAFC; border-left:3px solid #2563EB; padding:12px 14px; margin:0 0 18px; font-size:12px; line-height:1.6;">
          Untuk memastikan proses penerimaan berjalan lancar, mohon sertakan dokumen Delivery Note (DN) pada pengiriman dan pastikan setiap box untuk seluruh part telah dilengkapi Kanban yang sesuai. Apabila terdapat kendala yang berpotensi memengaruhi jadwal atau jumlah pengiriman, mohon segera informasikan kepada tim KBI agar dapat ditindaklanjuti dan mencegah keterlambatan maupun kekurangan pasokan.
        </p>

        <p style="margin-bottom:18px;">
          <a href="${webAppUrl}" style="background:#2563EB; color:#FFFFFF; text-decoration:none; padding:10px 18px; border-radius:8px; font-weight:bold; display:inline-block;">
            Buka Portal Supplier & Download DN / Kanban
          </a>
        </p>
        <p style="font-size:11px; color:#64748B;">Hormat kami,<br/><strong>PPC Department — PT. Kyoraku Blowmolding Indonesia</strong></p>
      </div>
    </div>
  `;

  MailApp.sendEmail({
    to: pic.PIC_Email,
    subject: `[ORDER KBI] Delivery Note ${order.DN_No} — ${order.Supplier_Name} (Deliv: ${order.Delivery_Date})`,
    htmlBody: htmlBody
  });

  return {
    success: true,
    message: `Email notifikasi DN ${dnNo} berhasil dikirim ke ${pic.PIC_Email} (${pic.PIC_Name})!`
  };
}

/**
 * ============================================================================
 * 5. WAREHOUSE RECEIVING QR SCAN VERIFICATION (2-STEP DN -> KANBAN -> CLOSED)
 * ============================================================================
 */
function processWhScan(payload) {
  requireSession_(payload, ['WH', 'SUPERADMIN']);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const code = String(payload.code || '').trim();
    const activeDnNo = String(payload.activeDnNo || '').trim();
    const scannedBy = String(payload.scannedBy || 'WH Receiving KBI');

    if (!code) return { success: false, message: 'Kode QR kosong.' };

    const ss = getActiveDB_();
    const ordSheet = ss.getSheetByName('Orders_DN');
    const kbSheet = ss.getSheetByName('Kanban_List');

    const orders = sheetToObjects_(ordSheet);
    const kanbans = sheetToObjects_(kbSheet);

    // Cek apakah QR adalah Nomor DN
    const matchedOrder = orders.find((o) => String(o.DN_No).toLowerCase() === code.toLowerCase());
    if (matchedOrder) {
      const dnKanbans = kanbans.filter((k) => k.DN_No === matchedOrder.DN_No);
      return {
        success: true,
        type: 'DN_LOADED',
        message: `QR DN ${matchedOrder.DN_No} dimuat. Silakan scan ${matchedOrder.Total_Box} QR Kanban.`,
        order: matchedOrder,
        kanbans: dnKanbans
      };
    }

    // Cek apakah QR adalah Serial Kanban 17-Digit
    const kbRowIdx = kanbans.findIndex((k) => String(k.Kanban_Serial).toLowerCase() === code.toLowerCase());
    if (kbRowIdx === -1) {
      return { success: false, message: `QR Code "${code}" tidak terdaftar di sistem KBI!` };
    }

    const kb = kanbans[kbRowIdx];
    if (activeDnNo && kb.DN_No !== activeDnNo) {
      return {
        success: false,
        message: `DITOLAK! Kanban ${kb.Kanban_Serial} milik DN ${kb.DN_No}, bukan DN aktif (${activeDnNo})!`
      };
    }

    if (String(kb.Scan_Status).toUpperCase() === 'RECEIVED') {
      return {
        success: false,
        message: `DOUBLE SCAN! Kanban ${kb.Kanban_Serial} sudah diterima pada ${kb.Scanned_At}.`
      };
    }

    // Update status Kanban menjadi RECEIVED
    const nowWib = getNowWIB_();
    const sheetRowNum = kbRowIdx + 2;
    kbSheet.getRange(sheetRowNum, 16, 1, 3).setValues([['RECEIVED', scannedBy, nowWib]]);
    kanbans[kbRowIdx].Scan_Status = 'RECEIVED';
    kanbans[kbRowIdx].Scanned_By = scannedBy;
    kanbans[kbRowIdx].Scanned_At = nowWib;

    // Hitung ulang progres pada Orders_DN
    const dnKanbans = kanbans.filter((k) => k.DN_No === kb.DN_No);
    const receivedCount = dnKanbans.filter((k) => String(k.Scan_Status).toUpperCase() === 'RECEIVED').length;
    const totalBox = dnKanbans.length;
    const isClosed = receivedCount >= totalBox;
    const newStatus = isClosed ? 'CLOSED' : 'PARTIAL';
    const closedAt = isClosed ? nowWib : '';

    const ordRowIdx = orders.findIndex((o) => o.DN_No === kb.DN_No);
    if (ordRowIdx !== -1) {
      const ordSheetRowNum = ordRowIdx + 2;
      ordSheet.getRange(ordSheetRowNum, 12, 1, 2).setValues([[receivedCount, newStatus]]);
      if (isClosed) {
        ordSheet.getRange(ordSheetRowNum, 16).setValue(closedAt);
      }
      orders[ordRowIdx].Scanned_Box = receivedCount;
      orders[ordRowIdx].Status = newStatus;
      orders[ordRowIdx].Closed_At = closedAt;
    }

    return {
      success: true,
      type: 'KANBAN_SCANNED',
      isClosed: isClosed,
      message: isClosed
        ? `LENGKAP! Seluruh ${totalBox} Kanban DN ${kb.DN_No} telah sesuai. Status DN otomatis CLOSED!`
        : `Kanban ${kb.Kanban_Serial} (${kb.Part_No}) diterima (${receivedCount}/${totalBox} Box).`,
      order: orders[ordRowIdx],
      kanbans: dnKanbans
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * 6. MASTER DATA CRUD (DB_MasterPart, DB_Suppliers, Users)
 * ============================================================================
 */
function saveMasterPart(payload) {
  requireSession_(payload, ['PPC', 'SUPERADMIN']);
  const mp = payload.masterPart;
  if (!mp || !mp.Inv_ID_KBI || !mp.Part_No) {
    return { success: false, message: 'Inv ID KBI dan Part No wajib diisi.' };
  }

  const ss = getActiveDB_();
  const sheet = ss.getSheetByName('DB_MasterPart');
  const existing = sheetToObjects_(sheet);
  const cleanInv = String(mp.Inv_ID_KBI).trim();

  const rowValues = [
    cleanInv,
    String(mp.Part_No).trim().toUpperCase(),
    String(mp.Part_Name || '').trim().toUpperCase(),
    String(mp.Model_Project || '').trim().toUpperCase(),
    String(mp.Characteristic || '').trim().toUpperCase(),
    String(mp.Customer_ID || '').trim().toUpperCase(),
    String(mp.Supplier_Code || 'S003').trim().toUpperCase(),
    Math.max(1, parseInt(mp.Std_Qty_Box, 10) || 1),
    FIXED_DOC_NO_REV
  ];

  const idx = existing.findIndex((x) => String(x.Inv_ID_KBI) === cleanInv);
  if (idx !== -1) {
    sheet.getRange(idx + 2, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return { success: true, message: `Master Part ${rowValues[1]} (${cleanInv}) berhasil disimpan!` };
}

function deleteMasterPart(payload) {
  requireSession_(payload, ['PPC', 'SUPERADMIN']);
  const ss = getActiveDB_();
  deleteRowsByColumnValue_(ss.getSheetByName('DB_MasterPart'), 1, String(payload.invId || '').trim());
  return { success: true, message: `Master Part ${payload.invId} dihapus.` };
}

function saveSupplierPIC(payload) {
  requireSession_(payload, ['SUPERADMIN']);
  const sp = payload.supplier;
  if (!sp || !sp.Supplier_Code || !sp.Supplier_Name) {
    return { success: false, message: 'Kode & Nama Supplier wajib diisi.' };
  }

  const ss = getActiveDB_();
  const sheet = ss.getSheetByName('DB_Suppliers');
  const existing = sheetToObjects_(sheet);
  const code = String(sp.Supplier_Code).trim().toUpperCase();
  const cleanWa = String(sp.PIC_WA || '').replace(/\D/g, '');
  const formattedWa = cleanWa.indexOf('0') === 0 ? '62' + cleanWa.slice(1) : cleanWa;

  const rowValues = [
    code,
    String(sp.Supplier_Name).trim().toUpperCase(),
    String(sp.PIC_Name || '').trim(),
    String(sp.PIC_Email || '').trim(),
    formattedWa,
    String(sp.Address || '').trim()
  ];

  const idx = existing.findIndex((x) => String(x.Supplier_Code).toUpperCase() === code);
  if (idx !== -1) {
    sheet.getRange(idx + 2, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return { success: true, message: `Kontak PIC ${rowValues[1]} (${code}) berhasil disimpan!` };
}

function addNewUser(payload) {
  requireSession_(payload, ['SUPERADMIN']);
  const ss = getActiveDB_();
  const sheet = ss.getSheetByName('Users');
  const users = sheetToObjects_(sheet);
  const uname = String(payload.username || '').trim();

  if (users.some((u) => String(u.Username).toLowerCase() === uname.toLowerCase())) {
    return { success: false, message: 'Username sudah terdaftar!' };
  }

  const role = String(payload.role || 'SUPPLIER').toUpperCase();
  const supCode = role === 'SUPPLIER' ? String(payload.supplierCode || uname).toUpperCase() : '';

  sheet.appendRow([
    `USR-${Date.now()}`,
    uname,
    String(payload.password || ''),
    String(payload.name || '').trim(),
    role,
    supCode,
    'ACTIVE'
  ]);

  return { success: true, message: `Akun ${uname} berhasil ditambahkan!` };
}