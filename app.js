// API_BASE uses relative URLs so it works on Vercel and any other host
const API_BASE = '';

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
                <span class="stat-label">Automation Status</span>
                <span class="stat-value" style="color: var(--success); font-size: 1.5rem;">ACTIVE</span>
            </div>
            <div class="stat-card">
                <span class="stat-label">Students</span>
                <span class="stat-value" id="stat-students">...</span>
            </div>
        </div>
        <section class="recent-leads" style="margin-top: 2rem;">
            <h3>Recent CRM Activity</h3>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Info</th>
                            <th>Status</th>
                            <th>Date</th>
                        </tr>
                    </thead>
                    <tbody id="dashboard-recent-body">
                        <tr><td colspan="4">Loading...</td></tr>
                    </tbody>
                </table>
            </div>
        </section>
    `;

    try {
        const [leadsRes, studentsRes] = await Promise.all([
            fetch(`${API_BASE}/leads`),
            fetch(`${API_BASE}/students`)
        ]);
        const leads = await leadsRes.json();
        const students = await studentsRes.json();

        document.getElementById('stat-total-leads').innerText = leads.length;
        document.getElementById('stat-students').innerText = students.length;

        const tbody = document.getElementById('dashboard-recent-body');
        if (leads.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">No activity found.</td></tr>';
        } else {
            tbody.innerHTML = leads.slice(0, 5).map(lead => `
                <tr>
                    <td>${lead.name || lead.phone}</td>
                    <td>${lead.course || 'New Lead'}</td>
                    <td><span class="badge badge-${lead.status.toLowerCase()}">${lead.status}</span></td>
                    <td>${new Date(lead.created_at).toLocaleDateString()}</td>
                </tr>
            `).join('');
        }
    } catch (e) {
        console.error('Dashboard Load Error:', e);
        document.getElementById('main-view').innerHTML = `<div class="error-card">Backend connection failed (Port 8000). Please check logs.</div>`;
    }
}

async function loadLeadsView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card" style="padding: 1.5rem;">
            <h3>Lead Pipeline</h3>
            <div class="table-container" style="margin-top: 1rem;">
                <table>
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Phone</th>
                            <th>Interest</th>
                            <th>Status</th>
                            <th>Created</th>
                        </tr>
                    </thead>
                    <tbody id="leads-table-body">
                        <tr><td colspan="5">Fetching...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>
    `;
    try {
        const response = await fetch(`${API_BASE}/leads`);
        const leads = await response.json();
        renderLeads(leads);
    } catch (e) {
        console.error(e);
    }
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
            <td><span class="badge badge-${lead.status.toLowerCase()}">${lead.status}</span></td>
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
                    <td><span class="badge badge-success">Paid</span></td>
                    <td>${new Date(s.created_at).toLocaleDateString()}</td>
                </tr>
            `).join('');
        }
    } catch (e) {
        console.error(e);
    }
}

function loadAutomationView() {
    document.getElementById('main-view').innerHTML = `
        <div class="card" style="padding: 2rem;">
            <h3>🤖 Automation Engine</h3>
            <div style="margin: 1.5rem 0; padding: 1.5rem; background: rgba(0,255,187,0.05); border-radius: 8px; border: 1px solid var(--accent);">
                <p><strong>Status:</strong> <span style="color: var(--success)">ACTIVE</span></p>
                <p><strong>Port:</strong> 8001</p>
            </div>
            <div class="workflows">
                <h4>Verified Sequences</h4>
                <ul style="list-style: none; padding: 0.5rem 0;">
                    <li style="padding: 0.8rem 0; border-bottom: 1px solid var(--border)">🟢 Lead Capture Webhook</li>
                    <li style="padding: 0.8rem 0; border-bottom: 1px solid var(--border)">🟢 1-Minute Testing Reminder</li>
                    <li style="padding: 0.8rem 0;">⚪ Fee Reminder (Scheduled)</li>
                </ul>
            </div>
        </div>
    `;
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
            } catch (err) {
                alert('Enrollment failed.');
            }
        };
    }
}
