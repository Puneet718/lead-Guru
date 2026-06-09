// Use relative URLs by default; allow localStorage override for local dev
const API_BASE = localStorage.getItem('api_base') || '';

const originalFetch = window.fetch;
window.fetch = async (...args) => {
    let [resource, config] = args;
    if (typeof resource === 'string' && resource.startsWith(API_BASE)) {
        config = config || {};
        config.headers = config.headers || {};
        const token = localStorage.getItem('token');
        if (token) {
            config.headers['Authorization'] = `Bearer ${token}`;
        }
    }
    const response = await originalFetch(resource, config);
    // Auto-logout on 401 Unauthorized
    if (response.status === 401) {
        localStorage.removeItem('token');
        window.location.href = 'login.html';
    }
    return response;
};

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    setupNavigation();
    loadDashboard();
    setupStudentForm();
}

function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-links li');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const page = item.getAttribute('data-page');
            const label = item.querySelector('.nav-label');
            const pageTitle = label ? label.innerText : 'Dashboard';
            
            navItems.forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            
            const titleElem = document.getElementById('page-title');
            if (titleElem) titleElem.innerText = pageTitle;
            
            switch(page) {
                case 'dashboard': loadDashboard(); break;
                case 'leads': loadLeadsView(); break;
                case 'students': loadStudentsView(); break;
                case 'automation': loadAutomationView(); break;
                case 'broadcast': loadBroadcastView(); break;
                case 'settings': loadSettingsView(); break;
                default: showComingSoon(pageTitle); break;
            }
        });
    });
}

function showComingSoon(title) {
    document.getElementById('main-view').innerHTML = `
        <div class="empty-state-card" style="padding: 4rem; text-align: center; background: var(--bg-card); border-radius: 12px; margin: 2rem;">
            <h2>${title}</h2>
            <p style="color: var(--text-secondary); margin-top: 1rem;">This module is coming in the next update.</p>
        </div>
    `;
}

async function loadDashboard() {
    document.getElementById('main-view').innerHTML = `
        <div class="stats-grid">
            <div class="stat-card">
                <span class="stat-label">Total Leads</span>
                <span class="stat-value" id="stat-total-leads">...</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">Interested</span>
                <span class="stat-value" id="stat-interested" style="color: var(--success);">...</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">New Leads</span>
                <span class="stat-value" id="stat-new">...</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">Students Enrolled</span>
                <span class="stat-value" id="stat-students">...</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">Pending Follow-ups</span>
                <span class="stat-value" id="stat-pending" style="color: var(--primary);">...</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">Messages Sent</span>
                <span class="stat-value" id="stat-sent" style="color: var(--text-secondary); font-size: 1.6rem;">...</span>
            </div>
        </div>
        <div class="chart-grid">
            <div class="card" style="margin-bottom:1rem;">
                <h3 style="margin-bottom:0.4rem; font-size:0.9rem; color:var(--text-secondary); padding-left:0.5rem;">Leads Over Time</h3>
                <div style="height:160px; position:relative;">
                    <canvas id="leadsChart"></canvas>
                </div>
            </div>
            <div class="card">
                <h3 style="margin-bottom:0.4rem; font-size:0.9rem; color:var(--text-secondary); padding-left:0.5rem;">Status Distribution</h3>
                <div style="height:160px; position:relative;">
                    <canvas id="statusChart"></canvas>
                </div>
            </div>
        </div>
    `;

    try {
        const [statsRes, analyticsRes] = await Promise.all([
            fetch(`${API_BASE}/dashboard/stats`),
            fetch(`${API_BASE}/dashboard/analytics`)
        ]);
        const stats = await statsRes.json();
        const analytics = await analyticsRes.json();

        document.getElementById('stat-total-leads').innerText = stats.total_leads;
        document.getElementById('stat-interested').innerText = stats.interested;
        document.getElementById('stat-new').innerText = stats.new_leads;
        document.getElementById('stat-students').innerText = stats.total_students;
        document.getElementById('stat-pending').innerText = stats.pending_followups;
        document.getElementById('stat-sent').innerText = `${stats.sent_messages} msgs`;

        // Render Leads Over Time Line Chart
        const lineCtx = document.getElementById('leadsChart').getContext('2d');
        new Chart(lineCtx, {
            type: 'line',
            data: {
                labels: analytics.dates.map(d => {
                    const parts = d.split('-'); return `${parts[2]}/${parts[1]}`;
                }),
                datasets: [{
                    label: 'New Leads',
                    data: analytics.leads_acquired,
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.2)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { 
                        grid: { color: 'rgba(51, 65, 85, 0.3)' }, 
                        ticks: { 
                            color: '#94a3b8', 
                            font: { size: 10 },
                            maxRotation: 45,
                            minRotation: 45 
                        } 
                    },
                    y: { 
                        grid: { color: 'rgba(51, 65, 85, 0.3)' }, 
                        ticks: { color: '#94a3b8', font: { size: 10 }, stepSize: 1 } 
                    }
                }
            }
        });

        // Render Status Distribution Doughnut Chart
        const doughnutCtx = document.getElementById('statusChart').getContext('2d');
        new Chart(doughnutCtx, {
            type: 'doughnut',
            data: {
                labels: ['NEW', 'INTERESTED', 'ENROLLED', 'LOST'],
                datasets: [{
                    data: [
                        analytics.status_distribution.NEW || 0,
                        analytics.status_distribution.INTERESTED || 0,
                        analytics.status_distribution.ENROLLED || 0,
                        analytics.status_distribution.LOST || 0
                    ],
                    backgroundColor: ['#60a5fa', '#34d399', '#a78bfa', '#f87171'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom', labels: { color: '#f8fafc', padding: 10, font: { size: 10 } } }
                },
                cutout: '70%'
            }
        });

    } catch (e) {
        console.error('Dashboard Load Error:', e);
        document.getElementById('main-view').innerHTML += `<div class="error-card">Backend connection failed (Port 8000). Please check logs.</div>`;
    }
}

async function loadLeadsView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card">
            <div class="leads-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
                <h3>Lead Pipeline</h3>
                <div class="leads-actions" style="display:flex; gap: 0.75rem; align-items:center;">
                    <input type="text" id="lead-search" class="search-bar search-bar-mobile" placeholder="🔍 Search..." oninput="filterLeads(this.value)">
                    <select id="status-filter" style="background:var(--bg-dark); color:var(--text-primary); border:1px solid var(--border); border-radius:8px; padding:0.6rem 0.8rem; font-size:13px;" onchange="filterLeads(document.getElementById('lead-search').value)">
                        <option value="">Status</option>
                        <option value="NEW">NEW</option>
                        <option value="INTERESTED">INTEREST</option>
                        <option value="ENROLLED">ENROLLED</option>
                        <option value="LOST">LOST</option>
                    </select>
                </div>
            </div>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th class="mobile-hide">Phone</th>
                            <th>Status</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody id="leads-table-body">
                        <tr><td colspan="4">Fetching...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>
    `;
    try {
        const response = await fetch(`${API_BASE}/leads`);
        window._allLeads = await response.json();
        renderLeads(window._allLeads);
    } catch (e) {
        console.error(e);
    }
}

function filterLeads(query) {
    const all = window._allLeads || [];
    const statusFilter = (document.getElementById('status-filter')?.value || '').toLowerCase();
    const q = query.toLowerCase();
    const filtered = all.filter(lead => {
        const matchesText = !q ||
            (lead.name || '').toLowerCase().includes(q) ||
            (lead.phone || '').toLowerCase().includes(q);
        const matchesStatus = !statusFilter || lead.status.toLowerCase() === statusFilter;
        return matchesText && matchesStatus;
    });
    renderLeads(filtered);
}

function renderLeads(leads) {
    const tbody = document.getElementById('leads-table-body');
    if (!tbody) return;
    if (leads.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">No leads found.</td></tr>';
        return;
    }
    tbody.innerHTML = leads.map(lead => `
        <tr>
            <td>${lead.name || 'Anonymous'}</td>
            <td>${lead.phone}</td>
            <td>${lead.course || 'Pending'}</td>
            <td>
                <select class="status-select" onchange="updateLeadStatus('${lead.id}', this.value)" style="background:var(--bg-dark); color:var(--text-primary); border:1px solid var(--border); border-radius:6px; padding:4px 8px; font-size:12px;">
                    <option value="NEW" ${lead.status === 'NEW' ? 'selected' : ''}>NEW</option>
                    <option value="INTERESTED" ${lead.status === 'INTERESTED' ? 'selected' : ''}>INTERESTED</option>
                    <option value="ENROLLED" ${lead.status === 'ENROLLED' ? 'selected' : ''}>ENROLLED</option>
                    <option value="LOST" ${lead.status === 'LOST' ? 'selected' : ''}>LOST</option>
                </select>
            </td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="showChatModal('${lead.id}')">💬 Chat</button>
            </td>
        </tr>
    `).join('');
}

async function showChatModal(leadId) {
    // Create modal if it doesn't exist
    let modal = document.getElementById('chat-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'chat-modal';
        modal.className = 'modal hidden';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-content card" style="width: 500px; max-height: 80vh; display: flex; flex-direction: column;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; border-bottom:1px solid var(--border); padding-bottom:1rem;">
                <h3 id="chat-title">Conversation History</h3>
                <button class="btn btn-secondary btn-sm" onclick="hideChatModal()">Close</button>
            </div>
            <div id="chat-history" style="flex-grow:1; overflow-y:auto; padding:1rem; background:var(--bg-dark); border-radius:8px; display:flex; flex-direction:column; gap:1rem;">
                <p style="text-align:center; color:var(--text-secondary);">Loading messages...</p>
            </div>
        </div>
    `;
    
    modal.classList.remove('hidden');

    try {
        const res = await fetch(`${API_BASE}/leads/${leadId}/messages`);
        const messages = await res.json();
        const historyDiv = document.getElementById('chat-history');
        
        if (messages.length === 0) {
            historyDiv.innerHTML = '<p style="text-align:center; color:var(--text-secondary); margin-top:2rem;">No messages yet.</p>';
            return;
        }

        historyDiv.innerHTML = messages.map(msg => `
            <div class="msg-bubble ${msg.direction.toLowerCase()}" style="
                max-width: 80%;
                padding: 10px 14px;
                border-radius: 12px;
                font-size: 0.95rem;
                ${msg.direction === 'INBOUND' ? 
                    'align-self: flex-start; background: var(--sidebar-bg); border: 1px solid var(--border);' : 
                    'align-self: flex-end; background: var(--primary); color: white;'
                }
            ">
                <div>${msg.content}</div>
                <div style="font-size: 0.7rem; margin-top: 4px; opacity: 0.7; text-align: right;">
                    ${new Date(msg.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                </div>
            </div>
        `).join('');
        
        // Scroll to bottom
        historyDiv.scrollTop = historyDiv.scrollHeight;
    } catch (e) {
        console.error(e);
    }
}

function hideChatModal() {
    const modal = document.getElementById('chat-modal');
    if (modal) modal.classList.add('hidden');
}

async function loadStudentsView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card" style="padding: 1.5rem;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <h3>Active Students</h3>
                <button class="btn btn-primary" onclick="showAddStudentModal()">+ Enroll New</button>
            </div>
            <div class="table-container" style="margin-top: 1rem;">
                <table>
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Phone</th>
                            <th>Fee Status</th>
                            <th>Enrolled</th>
                        </tr>
                    </thead>
                    <tbody id="students-table-body">
                        <tr><td colspan="4">Loading...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>
    `;
    try {
        const response = await fetch(`${API_BASE}/students`);
        const students = await response.json();
        const tbody = document.getElementById('students-table-body');
        if (students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">No students enrolled yet.</td></tr>';
        } else {
            tbody.innerHTML = students.map(s => `
                <tr>
                    <td>${s.name}</td>
                    <td>${s.phone}</td>
                    <td>
                        ${s.fee_due_date 
                            ? `<span class="badge ${new Date(s.fee_due_date) < new Date() ? 'badge-overdue' : 'badge-success'}">${new Date(s.fee_due_date).toLocaleDateString()}</span>`
                            : `<button class="btn btn-secondary btn-sm" onclick="setFeeDue('${s.id}')">Set Date</button>`
                        }
                    </td>
                    <td>${new Date(s.created_at).toLocaleDateString()}</td>
                </tr>
            `).join('');
        }
    } catch (e) {
        console.error(e);
    }
}

async function loadAutomationView() {
    document.getElementById('main-view').innerHTML = `
        <div class="automation-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2rem;">
            <h3>🤖 Automation Engine</h3>
            <button class="btn btn-primary" onclick="showCreateSequenceModal()">+ New Sequence</button>
        </div>
        
        <div id="sequences-container" class="sequences-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap:1.5rem;">
            <p>Loading sequences...</p>
        </div>
    `;

    try {
        const res = await fetch(`${API_BASE}/sequences`);
        const sequences = await res.json();
        const container = document.getElementById('sequences-container');
        
        if (sequences.length === 0) {
            container.innerHTML = `
                <div class="empty-state" style="grid-column: 1/-1; text-align:center; padding:4rem; background:var(--card-bg); border-radius:12px; border:1px dashed var(--border);">
                    <p style="color:var(--text-secondary);">No automation sequences found. Create your first one to start following up with leads automatically!</p>
                </div>
            `;
            return;
        }

        container.innerHTML = sequences.map(seq => `
            <div class="card sequence-card" style="padding:1.5rem; position:relative;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:1rem;">
                    <h4 style="margin:0">${seq.name}</h4>
                    <span class="badge ${seq.active ? 'badge-interested' : 'badge-secondary'}">${seq.active ? 'ACTIVE' : 'PAUSED'}</span>
                </div>
                <div id="steps-${seq.id}" class="steps-preview" style="margin:1rem 0; font-size:0.85rem; color:var(--text-secondary);">
                    Loading steps...
                </div>
                <button class="btn btn-secondary btn-sm" style="width:100%" onclick="showSequenceDetails('${seq.id}', '${seq.name}')">Edit Steps</button>
            </div>
        `).join('');

        // Load steps for each sequence
        sequences.forEach(async seq => {
            const stepsRes = await fetch(`${API_BASE}/sequences/${seq.id}/steps`);
            const steps = await stepsRes.json();
            const stepsDiv = document.getElementById(`steps-${seq.id}`);
            if (steps.length === 0) {
                stepsDiv.innerText = 'No steps defined yet.';
            } else {
                stepsDiv.innerHTML = steps.map(step => `
                    <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:4px;">
                        <span style="color:var(--primary)">•</span> Day ${step.delay_days}: ${step.message_body.substring(0, 30)}...
                    </div>
                `).join('');
            }
        });

    } catch (e) {
        console.error(e);
    }
}

function showCreateSequenceModal() {
    let modal = document.getElementById('base-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'base-modal';
        modal.className = 'modal hidden';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-content card" style="width: 400px;">
            <h3>Create New Sequence</h3>
            <form id="create-seq-form" style="margin-top:1.5rem;">
                <div class="form-group">
                    <label>Sequence Name</label>
                    <input type="text" id="seq-name" required placeholder="e.g., JEE Welcome Campaign">
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="hideBaseModal()">Cancel</button>
                    <button type="submit" class="btn btn-primary">Create Sequence</button>
                </div>
            </form>
        </div>
    `;
    modal.classList.remove('hidden');

    document.getElementById('create-seq-form').onsubmit = async (e) => {
        e.preventDefault();
        const name = document.getElementById('seq-name').value;
        try {
            const res = await fetch(`${API_BASE}/sequences`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            if (res.ok) {
                hideBaseModal();
                loadAutomationView();
            }
        } catch (err) {
            alert('Failed to create sequence.');
        }
    };
}

async function showSequenceDetails(seqId, seqName) {
    let modal = document.getElementById('base-modal');
    if (!modal) return;

    modal.innerHTML = `
        <div class="modal-content card" style="width: 550px; max-height: 80vh; display:flex; flex-direction:column;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem;">
                <h3>${seqName} Steps</h3>
                <button class="btn btn-secondary btn-sm" onclick="hideBaseModal()">Close</button>
            </div>
            
            <div id="steps-list" style="flex-grow:1; overflow-y:auto; margin-bottom:1.5rem; display:flex; flex-direction:column; gap:1rem;">
                <p>Loading steps...</p>
            </div>

            <div style="border-top:1px solid var(--border); padding-top:1.5rem;">
                <h4 style="margin-bottom:1rem;">Add New Step</h4>
                <form id="add-step-form">
                    <div style="display:flex; gap:1rem; margin-bottom:1rem;">
                        <div class="form-group" style="flex:1">
                            <label>Delay (Days)</label>
                            <input type="number" id="step-delay" required min="0" value="1">
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Message Template</label>
                        <textarea id="step-body" required placeholder="Hi {name}, how are you?" style="width:100%; height:80px; padding:0.8rem; background:var(--bg-dark); border:1px solid var(--border); border-radius:8px; color:white; resize:none;"></textarea>
                    </div>
                    <button type="submit" class="btn btn-primary" style="width:100%">+ Add Step</button>
                </form>
            </div>
        </div>
    `;

    renderSteps(seqId);

    document.getElementById('add-step-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
            delay_days: parseInt(document.getElementById('step-delay').value),
            message_body: document.getElementById('step-body').value
        };
        try {
            const res = await fetch(`${API_BASE}/sequences/${seqId}/steps`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                renderSteps(seqId);
                document.getElementById('add-step-form').reset();
            }
        } catch (err) {
            alert('Failed to add step.');
        }
    };
}

async function renderSteps(seqId) {
    const list = document.getElementById('steps-list');
    try {
        const res = await fetch(`${API_BASE}/sequences/${seqId}/steps`);
        const steps = await res.json();
        
        if (steps.length === 0) {
            list.innerHTML = '<p style="text-align:center; color:var(--text-secondary); margin-top:1rem;">No steps defined for this sequence.</p>';
            return;
        }

        list.innerHTML = steps.map(step => `
            <div style="background:var(--sidebar-bg); padding:1rem; border-radius:8px; border:1px solid var(--border);">
                <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;">
                    <span style="font-weight:600; color:var(--primary);">Day ${step.delay_days}</span>
                </div>
                <p style="font-size:0.9rem; margin:0;">${step.message_body}</p>
            </div>
        `).join('');
    } catch (e) {
        console.error(e);
    }
}

function hideBaseModal() {
    const modal = document.getElementById('base-modal');
    if (modal) modal.classList.add('hidden');
}

async function loadBroadcastView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card" style="padding: 2rem; max-width: 600px; margin: 0 auto;">
            <div style="display:flex; align-items:center; gap:1rem; margin-bottom:2rem;">
                <span style="font-size: 2.5rem;">📢</span>
                <div>
                    <h3 style="margin:0">Broadcast System</h3>
                    <p style="color:var(--text-secondary); font-size:0.9rem;">Send a message to all leads on WhatsApp</p>
                </div>
            </div>
            
            <form id="broadcast-form">
                <div class="form-group">
                    <label>Broadcast Message</label>
                    <textarea id="b-content" required placeholder="Type your announcement here..." 
                        style="width: 100%; height: 150px; padding: 1rem; background: var(--bg-dark); border: 1px solid var(--border); border-radius: 8px; color: white; font-family: inherit; resize: none;"></textarea>
                </div>
                
                <div style="background: rgba(59, 130, 246, 0.1); border-radius: 8px; padding: 1rem; margin-bottom: 2.5rem; border-left: 4px solid var(--primary);">
                    <p style="font-size: 0.85rem; color: var(--text-secondary);">
                        <strong>Note:</strong> This will send to all leads currently in your CRM. 
                        Make sure your content complies with WhatsApp business policies.
                    </p>
                </div>
                
                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 1rem; font-size: 1rem;">
                    🚀 Send Broadcast Now
                </button>
            </form>
            
            <div id="broadcast-status" class="hidden" style="margin-top: 1.5rem; text-align: center;">
                <p id="status-text"></p>
            </div>
        </div>
    `;

    const form = document.getElementById('broadcast-form');
    form.onsubmit = async (e) => {
        e.preventDefault();
        const content = document.getElementById('b-content').value;
        const btn = form.querySelector('button');
        const statusDiv = document.getElementById('broadcast-status');
        const statusText = document.getElementById('status-text');

        btn.disabled = true;
        btn.innerText = 'Sending...';

        try {
            const res = await fetch(`${API_BASE}/broadcast`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content })
            });
            const data = await res.json();
            
            statusDiv.classList.remove('hidden');
            if (res.ok) {
                statusText.innerHTML = `<span style="color:var(--success)">✅ Successfully sent to ${data.recipients} recipients!</span>`;
                form.reset();
            } else {
                statusText.innerHTML = `<span style="color:var(--danger)">❌ Failed to send. Please try again.</span>`;
            }
        } catch (err) {
            statusDiv.classList.remove('hidden');
            statusText.innerHTML = `<span style="color:var(--danger)">❌ Connection error. Is the backend running?</span>`;
        } finally {
            btn.disabled = false;
            btn.innerText = '🚀 Send Broadcast Now';
        }
    };
}

// Modal Logic
function showAddStudentModal() {
    document.getElementById('student-modal').classList.remove('hidden');
}

function hideModal() {
    document.getElementById('student-modal').classList.add('hidden');
}

function setupStudentForm() {
    const form = document.getElementById('student-form');
    if (form) {
        form.onsubmit = async (e) => {
            e.preventDefault();
            const payload = {
                name: document.getElementById('s-name').value,
                phone: document.getElementById('s-phone').value
            };
            try {
                const res = await fetch(`${API_BASE}/students`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                if (res.ok) {
                    alert('Student Enrolled Successfully!');
                    hideModal();
                    loadStudentsView();
                }
            } catch (e) {
                alert('Connection error');
            }
        };
    }
}
        async function loadUsersView() {
            document.getElementById('main-view').innerHTML = `
                <div class="card" style="padding: 1.5rem;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
                        <h3>Staff Management</h3>
                        <button class="btn btn-primary" onclick="showInviteUserModal()">+ Invite Staff</button>
                    </div>
                    <div class="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Email</th>
                                    <th>Role</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody id="users-body">
                                <tr><td colspan="4">Loading staff...</td></tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            `;

            try {
                const response = await fetch(`${API_BASE}/users`);
                if (!response.ok) {
                    if (response.status === 403) {
                        document.getElementById('users-body').innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--danger)">Permission denied. Only Admins can view this page.</td></tr>';
                        return;
                    }
                    throw new Error("Failed to fetch");
                }
                const users = await response.json();
                const tbody = document.getElementById('users-body');
                
                if (users.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">No staff members found.</td></tr>';
                    return;
                }

                tbody.innerHTML = users.map(user => `
                    <tr>
                        <td>${user.full_name || '-'}</td>
                        <td>${user.email}</td>
                        <td><span class="badge ${user.role === 'admin' ? 'badge-new' : 'badge-interested'}">${user.role.toUpperCase()}</span></td>
                        <td>
                            <button class="btn btn-secondary" onclick="deleteUser('${user.id}')" style="background:rgba(239,68,68,0.1);color:var(--danger);padding:0.4rem 0.8rem;">Revoke Access</button>
                        </td>
                    </tr>
                `).join('');
            } catch (e) {
                document.getElementById('users-body').innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--danger)">Failed to load users.</td></tr>';
            }
        }

        function showInviteUserModal() {
            const modal = document.getElementById('base-modal');
            const title = document.getElementById('base-modal-title');
            const content = document.getElementById('base-modal-content');
            
            title.innerText = 'Invite New Staff Member';
            content.innerHTML = `
                <div style="margin-bottom: 1rem;">
                    <label style="display:block; margin-bottom:0.5rem; color:var(--text-secondary)">Full Name</label>
                    <input type="text" id="new-user-name" class="search-bar" style="width:100%" placeholder="John Doe">
                </div>
                <div style="margin-bottom: 1rem;">
                    <label style="display:block; margin-bottom:0.5rem; color:var(--text-secondary)">Email Address</label>
                    <input type="email" id="new-user-email" class="search-bar" style="width:100%" placeholder="john@leadguru.com">
                </div>
                <div style="margin-bottom: 1.5rem;">
                    <label style="display:block; margin-bottom:0.5rem; color:var(--text-secondary)">Temporary Password</label>
                    <input type="password" id="new-user-password" class="search-bar" style="width:100%" placeholder="••••••••">
                </div>
                <button class="btn btn-primary" style="width:100%" onclick="inviteUser()">Send Invitation</button>
            `;
            modal.style.display = 'flex';
        }

        async function inviteUser() {
            const name = document.getElementById('new-user-name').value;
            const email = document.getElementById('new-user-email').value;
            const password = document.getElementById('new-user-password').value;
            
            if(!name || !email || !password) return alert('All fields are required');
            
            try {
                const res = await fetch(`${API_BASE}/users`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ full_name: name, email, password })
                });
                
                if (res.ok) {
                    closeModal();
                    loadUsersView();
                } else {
                    const error = await res.json();
                    alert(error.detail || 'Failed to create user');
                }
            } catch (e) {
                alert('Connection error');
            }
        }

        async function deleteUser(userId) {
            if(!confirm('Are you sure you want to revoke access for this user? They will be logged out immediately.')) return;
            
            try {
                const res = await fetch(`${API_BASE}/users/${userId}`, { method: 'DELETE' });
                if (res.ok) {
                    loadUsersView();
                } else {
                    alert('Failed to revoke access');
                }
            } catch (e) {
                alert('Connection error');
            }
        }

async function updateLeadStatus(leadId, newStatus) {
    try {
        await fetch(`${API_BASE}/leads/${leadId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });
        // Show a brief flash of confirmation
        const selects = document.querySelectorAll('.status-select');
        selects.forEach(s => {
            if (s.onchange && s.onchange.toString().includes(leadId)) {
                s.style.borderColor = 'var(--success)';
                setTimeout(() => s.style.borderColor = 'var(--border)', 1200);
            }
        });
    } catch (err) {
        alert('Failed to update lead status.');
    }
}

function setFeeDue(studentId) {
    const date = prompt('Enter fee due date (YYYY-MM-DD):');
    if (!date) return;
    fetch(`${API_BASE}/students/${studentId}/fee-due`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fee_due_date: date })
    }).then(res => {
        if (res.ok) loadStudentsView();
        else alert('Failed to set due date.');
    }).catch(() => alert('Connection error.'));
}

async function loadSettingsView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card" style="padding: 2rem; max-width: 600px; margin: 0 auto;">
            <div style="display:flex; align-items:center; gap:1rem; margin-bottom:2rem;">
                <span style="font-size: 2.5rem;">⚙️</span>
                <div>
                    <h3 style="margin:0">Institute Settings</h3>
                    <p style="color:var(--text-secondary); font-size:0.9rem;">Configure your WhatsApp CRM preferences</p>
                </div>
            </div>
            
            <form id="settings-form">
                <div class="form-group" style="margin-bottom:1.5rem;">
                    <label>Institute Name</label>
                    <input type="text" id="set-inst-name" required placeholder="e.g., Puneet Institute" 
                        style="width: 100%; padding: 0.8rem; background: var(--bg-dark); border: 1px solid var(--border); border-radius: 8px; color: white;">
                </div>
                
                <div class="form-group" style="margin-bottom:1.5rem;">
                    <label>WhatsApp Business API Token</label>
                    <input type="password" id="set-wa-token" placeholder="EAAB..." 
                        style="width: 100%; padding: 0.8rem; background: var(--bg-dark); border: 1px solid var(--border); border-radius: 8px; color: white;">
                    <small style="color:var(--text-secondary); display:block; margin-top:0.4rem;">Used for sending automated templates and broadcasts.</small>
                </div>
                
                <div class="form-group" style="margin-bottom:2rem;">
                    <label>Default Course/Product</label>
                    <input type="text" id="set-default-course" placeholder="e.g., JEE Advanced Coaching" 
                        style="width: 100%; padding: 0.8rem; background: var(--bg-dark); border: 1px solid var(--border); border-radius: 8px; color: white;">
                </div>
                
                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 1rem; font-size: 1rem;">
                    Save Settings
                </button>
            </form>
            
            <div id="settings-status" class="hidden" style="margin-top: 1.5rem; text-align: center;">
                <p id="settings-status-text"></p>
            </div>
        </div>
    `;

    // Load existing settings
    try {
        const res = await fetch(`${API_BASE}/settings`);
        if (res.ok) {
            const settings = await res.json();
            document.getElementById('set-inst-name').value = settings.institute_name || '';
            document.getElementById('set-wa-token').value = settings.wa_api_token || '';
            document.getElementById('set-default-course').value = settings.default_course || '';
            
            // Update sidebar profile name if a name exists
            if (settings.institute_name) {
                const userNameElem = document.querySelector('.user-name');
                if (userNameElem) userNameElem.innerText = settings.institute_name;
            }
        }
    } catch (e) {
        console.error("Could not load settings:", e);
    }

    const form = document.getElementById('settings-form');
    form.onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
            institute_name: document.getElementById('set-inst-name').value,
            wa_api_token: document.getElementById('set-wa-token').value,
            default_course: document.getElementById('set-default-course').value
        };
        
        const btn = form.querySelector('button');
        const statusDiv = document.getElementById('settings-status');
        const statusText = document.getElementById('settings-status-text');

        btn.disabled = true;
        btn.innerText = 'Saving...';

        try {
            const res = await fetch(`${API_BASE}/settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            
            statusDiv.classList.remove('hidden');
            if (res.ok) {
                statusText.innerHTML = `<span style="color:var(--success)">✅ Settings saved successfully!</span>`;
                // Update sidebar profile name
                const userNameElem = document.querySelector('.user-name');
                if (userNameElem && payload.institute_name) {
                    userNameElem.innerText = payload.institute_name;
                }
            } else {
                statusText.innerHTML = `<span style="color:var(--danger)">❌ Failed to save settings.</span>`;
            }
        } catch (err) {
            statusDiv.classList.remove('hidden');
            statusText.innerHTML = `<span style="color:var(--danger)">❌ Connection error.</span>`;
        } finally {
            btn.disabled = false;
            btn.innerText = 'Save Settings';
            setTimeout(() => statusDiv.classList.add('hidden'), 3000);
        }
    };
}

async function syncWhatsApp() {
    const btn = document.querySelector('.sync-btn');
    const originalText = btn ? btn.innerText : 'Sync WhatsApp';
    
    if (btn) {
        btn.disabled = true;
        btn.innerText = 'Syncing... ⏳';
    }
    
    try {
        const response = await fetch(`${API_BASE}/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (response.ok) {
            const result = await response.json();
            alert(`✅ ${result.message}`);
            
            // Reload the current view (Dashboard or Leads) to show the new synced lead
            const activeNav = document.querySelector('.nav-links li.active');
            if (activeNav) {
                const page = activeNav.getAttribute('data-page');
                if (page === 'dashboard') {
                    loadDashboard();
                } else if (page === 'leads') {
                    loadLeadsView();
                }
            }
        } else {
            const errData = await response.json();
            alert(`❌ Sync Failed: ${errData.detail || 'Could not connect to WhatsApp API.'}`);
        }
    } catch (err) {
        console.error(err);
        alert('❌ Network connection error. Is the backend running?');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = originalText;
        }
    }
}

