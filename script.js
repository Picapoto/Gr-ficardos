// script.js
const STORAGE_KEY = 'financial_dashboard_multifund_v1';

// --- DATA MANAGER ---
class DataManager {
    static getDB() {
        const data = localStorage.getItem(STORAGE_KEY);
        if (!data) return {};
        return JSON.parse(data);
    }

    static saveDB(db) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    }

    static bulkImport(records) {
        const db = this.getDB();
        records.forEach(r => {
            if (!db[r.fundName]) {
                db[r.fundName] = { name: r.fundName, classification: r.classification, currencies: {} };
            } else if (r.classification && !db[r.fundName].classification) {
                db[r.fundName].classification = r.classification;
            }
            if (!db[r.fundName].currencies[r.currency]) {
                db[r.fundName].currencies[r.currency] = { records: {} };
            }
            db[r.fundName].currencies[r.currency].records[r.date] = r.value;
        });
        this.saveDB(db);
    }

    static addFundRecord(fundName, date, currency, value, classification = '') {
        this.bulkImport([{fundName, date, currency, value, classification}]);
    }

    static deleteRecord(fundName, date) {
        const db = this.getDB();
        if(!db[fundName]) return;

        Object.keys(db[fundName].currencies).forEach(curr => {
            if (db[fundName].currencies[curr].records[date] !== undefined) {
                delete db[fundName].currencies[curr].records[date];
            }
        });
        
        this.saveDB(db);
    }

    static clearAll() {
        if(confirm('¿Estás seguro de borrar TODA la base de datos de fondos? Esto no se puede deshacer.')) {
            localStorage.removeItem(STORAGE_KEY);
            return true;
        }
        return false;
    }

    static getFundList() {
        const db = this.getDB();
        return Object.keys(db).sort();
    }

    static getFundData(fundName) {
        const db = this.getDB();
        return db[fundName] || null;
    }
}

// --- CALCULATOR ---
class Calculator {
    static getProcessedData(fundName) {
        const fund = DataManager.getFundData(fundName);
        if (!fund) return null;

        const processed = {
            name: fund.name,
            classification: fund.classification,
            currencies: {}
        };

        Object.keys(fund.currencies).forEach(curr => {
            const recordsObj = fund.currencies[curr].records;
            const dates = Object.keys(recordsObj).sort((a, b) => new Date(a) - new Date(b));
            
            const arr = [];
            let baseValue = null;
            let baseDate = null;

            dates.forEach(date => {
                const val = recordsObj[date];
                if (baseValue === null && val !== null && val !== undefined) {
                    baseValue = val;
                    baseDate = date;
                }
                
                let variation = 0;
                if (baseValue && baseValue !== 0) {
                    variation = ((val - baseValue) / baseValue) * 100;
                }

                arr.push({
                    date: date,
                    value: val,
                    variation: variation,
                    isBase: date === baseDate
                });
            });

            processed.currencies[curr] = arr;
        });

        return processed;
    }

    static getStats(processedFundData) {
        if (!processedFundData) return null;
        const stats = {};

        Object.keys(processedFundData.currencies).forEach(curr => {
            const arr = processedFundData.currencies[curr];
            if (arr.length === 0) return;

            const latest = arr[arr.length - 1];
            const maxVal = Math.max(...arr.map(d => d.value));
            const minVal = Math.min(...arr.map(d => d.value));
            const maxVar = Math.max(...arr.map(d => d.variation));
            const minVar = Math.min(...arr.map(d => d.variation));

            stats[curr] = {
                currentValue: latest.value,
                currentVariation: latest.variation,
                maxVal, minVal, maxVar, minVar,
                latestDate: latest.date
            };
        });

        return stats;
    }
}

// --- UI CONTROLLER ---
class UIController {
    static currentChartRange = 'all';
    static currentFund = null;

    static init() {
        this.fundSelector = document.getElementById('fund-selector');
        this.form = document.getElementById('record-form');
        
        const today = new Date().toISOString().split('T')[0];
        document.getElementById('date-input').value = today;
        document.getElementById('date-input').max = today;

        // Events
        this.fundSelector.addEventListener('change', (e) => this.selectFund(e.target.value));
        this.form.addEventListener('submit', this.handleFormSubmit.bind(this));
        
        document.getElementById('btn-clear-all').addEventListener('click', () => {
            if(DataManager.clearAll()) {
                this.updateFundList();
                this.selectFund(null);
            }
        });

        document.getElementById('btn-export').addEventListener('click', this.exportCSV.bind(this));
        
        const importInput = document.getElementById('file-import');
        document.getElementById('btn-import').addEventListener('click', () => importInput.click());
        importInput.addEventListener('change', this.importExcel.bind(this));

        // Chart filters
        document.querySelectorAll('.btn-filter').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('.btn-filter').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                this.currentChartRange = e.target.dataset.range;
                this.updateChartsOnly();
            });
        });

        this.updateFundList();
        this.selectFund(null);
    }

    static updateFundList() {
        const list = document.getElementById('fund-list');
        list.innerHTML = '';
        const funds = DataManager.getFundList();
        funds.forEach(f => {
            const option = document.createElement('option');
            option.value = f;
            list.appendChild(option);
        });
    }

    static selectFund(fundName) {
        if (!fundName || !DataManager.getFundData(fundName)) {
            this.currentFund = null;
            document.getElementById('empty-state').style.display = 'flex';
            document.getElementById('main-content').style.display = 'none';
            this.fundSelector.value = '';
            return;
        }

        this.currentFund = fundName;
        document.getElementById('empty-state').style.display = 'none';
        document.getElementById('main-content').style.display = 'block';
        
        const processed = Calculator.getProcessedData(fundName);
        
        document.getElementById('display-fund-name').textContent = processed.name;
        document.getElementById('display-fund-class').textContent = processed.classification || 'Sin clasificación';

        this.buildDynamicForm(processed.currencies);
        this.updateAll();
    }

    static buildDynamicForm(currencies) {
        const container = document.getElementById('dynamic-form-inputs');
        container.innerHTML = '';
        Object.keys(currencies).forEach(curr => {
            const step = curr === 'CLP' ? '0.01' : '0.0001';
            container.innerHTML += `
                <div class="form-group">
                    <label for="input-${curr}">Valor Cuota (${curr})</label>
                    <input type="number" id="input-${curr}" step="${step}" min="0" placeholder="Ej: 1500.50">
                </div>
            `;
        });
    }

    static handleFormSubmit(e) {
        e.preventDefault();
        if(!this.currentFund) return;
        
        const date = document.getElementById('date-input').value;
        const processed = Calculator.getProcessedData(this.currentFund);
        let recordsAdded = 0;
        
        Object.keys(processed.currencies).forEach(curr => {
            const input = document.getElementById(`input-${curr}`);
            if (input && input.value) {
                const val = parseFloat(input.value);
                if (!isNaN(val)) {
                    DataManager.addFundRecord(this.currentFund, date, curr, val, processed.classification);
                    input.value = '';
                    recordsAdded++;
                }
            }
        });
        
        if (recordsAdded > 0) {
            this.updateAll();
        } else {
            alert('Por favor ingrese al menos un valor.');
        }
    }

    static handleDelete(date) {
        if(!confirm('¿Eliminar todos los registros de este fondo para esta fecha?')) return;
        DataManager.deleteRecord(this.currentFund, date);
        this.updateAll();
    }

    static updateAll() {
        if(!this.currentFund) return;
        const processedData = Calculator.getProcessedData(this.currentFund);
        const stats = Calculator.getStats(processedData);

        this.renderStats(stats);
        this.renderTable(processedData);
        this.updateChartsOnly();
    }

    static updateChartsOnly() {
        if(!this.currentFund) return;
        const processedData = Calculator.getProcessedData(this.currentFund);
        ChartController.updateCharts(processedData, this.currentChartRange);
    }

    static formatPercent(value) {
        const prefix = value > 0 ? '+' : '';
        return `${prefix}${value.toFixed(2)}%`;
    }

    static formatDate(dateString) {
        if(!dateString) return '';
        const parts = dateString.split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    
    static getBadgeClass(val) {
        return val > 0 ? 'positive' : (val < 0 ? 'negative' : 'neutral');
    }

    static getIcon(val) {
        return val > 0 ? '<i class="fa-solid fa-arrow-trend-up"></i>' : (val < 0 ? '<i class="fa-solid fa-arrow-trend-down"></i>' : '<i class="fa-solid fa-minus"></i>');
    }

    static renderStats(stats) {
        const container = document.getElementById('dynamic-stats');
        container.innerHTML = '';
        if (!stats) return;

        Object.keys(stats).forEach(curr => {
            const st = stats[curr];
            const icon = curr === 'CLP' ? '<i class="fa-solid fa-peso-sign"></i>' : (curr === 'USD' ? '<i class="fa-solid fa-dollar-sign"></i>' : '<i class="fa-solid fa-money-bill"></i>');
            const colorClass = curr === 'CLP' ? 'color: var(--color-positive);' : 'color: var(--accent-primary);';
            const valClass = st.currentVariation > 0 ? 'positive' : (st.currentVariation < 0 ? 'negative' : '');
            const valClassMax = st.maxVar > 0 ? 'positive' : (st.maxVar < 0 ? 'negative' : '');
            const valClassMin = st.minVar > 0 ? 'positive' : (st.minVar < 0 ? 'negative' : '');

            container.innerHTML += `
                <div class="stat-card">
                    <div class="stat-icon" style="${colorClass}">${icon}</div>
                    <div class="stat-info">
                        <span class="stat-label">Rendimiento (${curr})</span>
                        <h2 class="stat-value ${valClass}">${this.formatPercent(st.currentVariation)}</h2>
                        <span class="stat-subtext">Valor: ${st.currentValue.toLocaleString(undefined, {minimumFractionDigits: 2})}</span>
                    </div>
                </div>
                <div class="stat-card compact-stats">
                    <div class="stat-row">
                        <span class="stat-label">Máx Histórico (${curr}):</span>
                        <span class="stat-value-small ${valClassMax}">${this.formatPercent(st.maxVar)}</span>
                    </div>
                    <div class="stat-row">
                        <span class="stat-label">Mín Histórico (${curr}):</span>
                        <span class="stat-value-small ${valClassMin}">${this.formatPercent(st.minVar)}</span>
                    </div>
                </div>
            `;
        });
    }

    static renderTable(processedFundData) {
        const thead = document.getElementById('table-head');
        const tbody = document.getElementById('table-body');
        
        const currencies = Object.keys(processedFundData.currencies).sort();
        
        // Thead
        let headRow = `<tr><th>Fecha <i class="fa-solid fa-sort"></i></th>`;
        currencies.forEach(c => {
            headRow += `<th>Valor ${c}</th><th>Var. ${c} (%)</th>`;
        });
        headRow += `<th>Acciones</th></tr>`;
        thead.innerHTML = headRow;

        // Tbody
        tbody.innerHTML = '';
        const allDatesSet = new Set();
        currencies.forEach(c => {
            processedFundData.currencies[c].forEach(d => allDatesSet.add(d.date));
        });
        const sortedDates = Array.from(allDatesSet).sort((a,b) => new Date(b) - new Date(a));

        sortedDates.forEach(date => {
            const tr = document.createElement('tr');
            let isBaseForAny = false;
            
            let rowHtml = `<td>${this.formatDate(date)}</td>`;
            
            currencies.forEach(c => {
                const record = processedFundData.currencies[c].find(r => r.date === date);
                if (record) {
                    if (record.isBase) isBaseForAny = true;
                    rowHtml += `<td>${record.value.toLocaleString(undefined, {minimumFractionDigits: 2})}</td>`;
                    rowHtml += `<td><span class="badge ${this.getBadgeClass(record.variation)}">${this.getIcon(record.variation)} ${this.formatPercent(record.variation)}</span></td>`;
                } else {
                    rowHtml += `<td>-</td><td>-</td>`;
                }
            });
            
            if (isBaseForAny) {
                 rowHtml = rowHtml.replace('</td>', ' <span class="badge neutral">Base</span></td>');
            }

            rowHtml += `
                <td>
                    <button class="btn-icon delete" onclick="UIController.handleDelete('${date}')" title="Eliminar">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </td>
            `;
            tr.innerHTML = rowHtml;
            tbody.appendChild(tr);
        });
    }

    static importExcel(e) {
        const file = e.target.files[0];
        if (!file) return;

        document.getElementById('empty-state').querySelector('h2').textContent = 'Procesando archivo...';

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, {type: 'array'});
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const json = XLSX.utils.sheet_to_json(worksheet, {header: 1, defval: null});
                
                const headerRow = json[0] || [];
                const datesMap = {}; 
                
                // Parse dates from Col E (index 4) onwards
                for (let c = 4; c < headerRow.length; c++) {
                    let cellVal = headerRow[c];
                    if (cellVal === null || cellVal === undefined || cellVal === '') break;
                    
                    let parsedDate = null;
                    if (typeof cellVal === 'number') {
                        const jsDate = new Date(Math.round((cellVal - 25569) * 86400 * 1000));
                        parsedDate = jsDate.toISOString().split('T')[0];
                    } else if (typeof cellVal === 'string') {
                        const parts = cellVal.split(/[\/\-]/);
                        if (parts.length === 3) {
                            let day = parts[0], month = parts[1], year = parts[2];
                            if (year.length === 2) year = "20" + year; 
                            parsedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
                        } else {
                            const dateObj = new Date(cellVal);
                            if (!isNaN(dateObj.getTime())) parsedDate = dateObj.toISOString().split('T')[0];
                        }
                    }
                    
                    if (parsedDate) datesMap[c] = parsedDate;
                    else break;
                }

                const newRecords = [];
                // Parse Data Rows
                for (let i = 1; i < json.length; i++) {
                    const row = json[i];
                    if (!row || !row[0]) continue; 

                    let fundName = String(row[0]).trim();
                    let currency = row[1] ? String(row[1]).trim().toUpperCase() : 'UNKNOWN';
                    let classification = row[2] ? String(row[2]).trim() : '';

                    for (let c = 4; c < row.length; c++) {
                        if (!datesMap[c]) break; 
                        
                        let valStr = row[c];
                        if (valStr === null || valStr === undefined || valStr === '') continue;

                        let valNum = valStr;
                        if (typeof valStr === 'string') {
                            valStr = valStr.replace(/[a-zA-Z$\s]/g, '');
                            if (valStr.includes(',') && valStr.includes('.')) {
                                valStr = valStr.replace(/\./g, '').replace(',', '.');
                            } else if (valStr.includes(',')) {
                                valStr = valStr.replace(',', '.');
                            }
                            valNum = parseFloat(valStr);
                        }

                        if (!isNaN(valNum)) {
                            newRecords.push({
                                fundName, currency, classification, date: datesMap[c], value: valNum
                            });
                        }
                    }
                }
                
                DataManager.bulkImport(newRecords);
                alert(`Se importaron ${newRecords.length} datos de fondos correctamente.`);
                
                this.updateFundList();
                document.getElementById('empty-state').querySelector('h2').textContent = 'Selecciona un fondo';
                
            } catch (err) {
                alert('Hubo un error procesando el archivo.');
                console.error(err);
            }
            e.target.value = ''; 
        };
        reader.readAsArrayBuffer(file);
    }

    static exportCSV() {
        const db = DataManager.getDB();
        const rows = ['Fondo,Clasificacion,Moneda,Fecha,Valor'];
        
        Object.keys(db).forEach(fundName => {
            const fund = db[fundName];
            Object.keys(fund.currencies).forEach(curr => {
                const records = fund.currencies[curr].records;
                Object.keys(records).forEach(date => {
                    rows.push(`"${fundName}","${fund.classification}","${curr}",${date},${records[date]}`);
                });
            });
        });

        const csvString = rows.join('\n');
        const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `bd_fondos_${new Date().toISOString().split('T')[0]}.csv`;
        link.click();
    }
}

// --- CHART CONTROLLER ---
class ChartController {
    static chartInstances = {};

    static updateCharts(processedFundData, range) {
        const container = document.getElementById('charts-container');
        container.innerHTML = ''; 
        
        Object.values(this.chartInstances).forEach(c => c.destroy());
        this.chartInstances = {};

        const currencies = Object.keys(processedFundData.currencies);
        
        currencies.forEach((curr, index) => {
            let dataArr = processedFundData.currencies[curr];
            if (range !== 'all' && dataArr.length > 0) {
                const sortedData = [...dataArr].sort((a, b) => new Date(a.date) - new Date(b.date));
                const latestDate = new Date(sortedData[sortedData.length - 1].date);
                let cutoffDate = new Date(latestDate);

                switch(range) {
                    case '1m': cutoffDate.setMonth(cutoffDate.getMonth() - 1); break;
                    case '3m': cutoffDate.setMonth(cutoffDate.getMonth() - 3); break;
                    case '6m': cutoffDate.setMonth(cutoffDate.getMonth() - 6); break;
                    case '1y': cutoffDate.setFullYear(cutoffDate.getFullYear() - 1); break;
                    case 'ytd': cutoffDate = new Date(latestDate.getFullYear(), 0, 1); break;
                }
                dataArr = sortedData.filter(d => new Date(d.date) >= cutoffDate);
            }
            
            const card = document.createElement('div');
            card.className = 'chart-card';
            card.innerHTML = `
                <div class="card-header">
                    <h3>Evolución (${curr})</h3>
                </div>
                <div class="chart-container">
                    <canvas id="chart-${curr}"></canvas>
                </div>
            `;
            container.appendChild(card);

            const ctx = document.getElementById(`chart-${curr}`).getContext('2d');
            const color = curr === 'CLP' ? '#10b981' : (curr === 'USD' ? '#f59e0b' : '#3b82f6');
            const bgColor = curr === 'CLP' ? 'rgba(16, 185, 129, 0.1)' : (curr === 'USD' ? 'rgba(245, 158, 11, 0.1)' : 'rgba(59, 130, 246, 0.1)');

            this.chartInstances[curr] = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: dataArr.map(d => UIController.formatDate(d.date)),
                    datasets: [{
                        label: `Variación %`, // Plotting % Variation as Y axis
                        data: dataArr.map(d => d.variation),
                        borderColor: color,
                        backgroundColor: bgColor,
                        borderWidth: 2,
                        pointBackgroundColor: color,
                        pointRadius: 2,
                        fill: true,
                        tension: 0.4,
                        rawValues: dataArr.map(d => d.value) // custom property for tooltip
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: 'rgba(15, 23, 42, 0.9)',
                            callbacks: {
                                label: function(context) {
                                    const variation = context.parsed.y.toFixed(2) + '%';
                                    const rawValue = context.dataset.rawValues[context.dataIndex].toLocaleString(undefined, {minimumFractionDigits: 2});
                                    return `Var: ${variation} | Valor: ${rawValue}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: { grid: { color: 'rgba(255, 255, 255, 0.05)' } },
                        y: { 
                            grid: { color: 'rgba(255, 255, 255, 0.05)' },
                            ticks: { callback: function(value) { return value + '%'; } }
                        }
                    }
                }
            });
        });
    }
}

// Init
document.addEventListener('DOMContentLoaded', () => {
    Chart.defaults.color = '#94a3b8';
    Chart.defaults.font.family = "'Inter', sans-serif";
    UIController.init();
});
