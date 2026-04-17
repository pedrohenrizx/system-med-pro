// --- Toast Notification System ---
function showToast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'fixed bottom-4 right-4 z-50 flex flex-col space-y-2';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    const bgColor = type === 'success' ? 'bg-green-500' : (type === 'error' ? 'bg-red-500' : 'bg-blue-500');
    toast.className = `text-white px-6 py-3 rounded shadow-lg transition-opacity duration-300 ${bgColor}`;
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Helper function for API calls
async function apiCall(url, method = 'GET', body = null) {
    const options = {
        method,
        headers: {
            'Content-Type': 'application/json'
        }
    };
    if (body) {
        options.body = JSON.stringify(body);
    }
    try {
        const response = await fetch(url, options);
        const data = await response.json();

        // Global error handling for unauthorized
        if (response.status === 401 && window.location.pathname !== '/index.html' && window.location.pathname !== '/register.html') {
            window.location.href = '/index.html';
        }

        if (data.error && method !== 'GET') {
            showToast(data.error, 'error');
        }

        return data;
    } catch (error) {
        console.error('API Error:', error);
        showToast('Network error occurred.', 'error');
        return { error: 'Network error' };
    }
}

// Check if user is authenticated
async function checkAuth() {
    const res = await apiCall('/api/me');
    if (res.user) {
        return res.user;
    }
    return null;
}

// Logout function
async function logout() {
    await apiCall('/api/logout', 'POST');
    window.location.href = '/index.html';
}

// Ensure auth for protected pages
async function requireAuth() {
    const user = await checkAuth();
    if (!user) {
        window.location.href = '/index.html';
    }
    return user;
}

// --- Loading Spinner ---
function toggleLoading(show) {
    let loader = document.getElementById('global-loader');
    if (show) {
        if (!loader) {
            loader = document.createElement('div');
            loader.id = 'global-loader';
            loader.className = 'fixed inset-0 bg-gray-900 bg-opacity-50 z-50 flex justify-center items-center';
            loader.innerHTML = '<div class="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-white"></div>';
            document.body.appendChild(loader);
        }
    } else {
        if (loader) loader.remove();
    }
}

// Common UI elements like Navbar can be injected here
function renderNavbar(userName) {
    const currentPath = window.location.pathname;

    const getNavClass = (path) => {
        const baseClass = "px-3 py-2 rounded-md text-sm font-medium transition-colors ";
        return currentPath.includes(path)
            ? baseClass + "bg-blue-800 text-white"
            : baseClass + "text-white hover:bg-blue-700";
    };

    const navHTML = `
        <nav class="bg-blue-600 shadow-lg">
            <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div class="flex items-center justify-between h-16">
                    <div class="flex items-center">
                        <div class="flex-shrink-0 text-white font-bold text-xl">
                            System-Med
                        </div>
                        <div class="hidden md:block">
                            <div class="ml-10 flex items-baseline space-x-4">
                                <a href="/dashboard.html" class="${getNavClass('/dashboard.html')}">Dashboard</a>
                                <a href="/medications.html" class="${getNavClass('/medications.html')}">Medications</a>
                                <a href="/calendar.html" class="${getNavClass('/calendar.html')}">Calendar</a>
                                <a href="/reports.html" class="${getNavClass('/reports.html')}">Reports</a>
                            </div>
                        </div>
                    </div>
                    <div class="hidden md:block">
                        <div class="ml-4 flex items-center md:ml-6">
                            <a href="/profile.html" class="${getNavClass('/profile.html')} mr-4">
                                <span class="flex items-center space-x-2">
                                    <div class="w-6 h-6 rounded-full bg-white text-blue-600 flex items-center justify-center font-bold text-xs uppercase">${userName.charAt(0)}</div>
                                    <span>${userName}</span>
                                </span>
                            </a>
                            <button onclick="logout()" class="text-white hover:bg-blue-700 px-3 py-2 rounded-md text-sm font-medium">Logout</button>
                        </div>
                    </div>
                </div>
            </div>
        </nav>
    `;
    const navContainer = document.getElementById('navbar-container');
    if (navContainer) {
        navContainer.innerHTML = navHTML;
    }
}
