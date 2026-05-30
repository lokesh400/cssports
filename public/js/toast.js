document.addEventListener('DOMContentLoaded', function () {
    const toasts = document.querySelectorAll('.flash-message');
    toasts.forEach((toast) => {
        // Apply initial layout
        toast.style.opacity = 1;
        toast.style.transform = 'translateY(0)';
        
        setTimeout(() => {
            toast.style.opacity = 0;
            toast.style.transform = 'translateY(-20px)';
            setTimeout(() => {
                toast.remove();
            }, 500);
        }, 2500);
    });
});

// Dynamic Client-side Toast Generator
window.showToast = function(message, type = 'success') {
    let container = document.getElementById('toast-cont');
    if (!container) {
        container = document.createElement('section');
        container.id = 'toast-cont';
        document.body.appendChild(container);
    }
    
    const toast = document.createElement('div');
    toast.className = `flash-message ${type}`;
    toast.innerHTML = `
        <div class="toast-loader"></div>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Smooth transition entry
    setTimeout(() => {
        toast.style.opacity = 1;
        toast.style.transform = 'translateY(0)';
    }, 50);
    
    // Auto-dismissal pipeline
    setTimeout(() => {
        toast.style.opacity = 0;
        toast.style.transform = 'translateY(-20px)';
        setTimeout(() => {
            toast.remove();
        }, 500);
    }, 2800);
};