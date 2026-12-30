// Menu and footer shared by the public pages. Edit them here, once.
//
//   <site-header active="about"></site-header>   top menu + mobile slide-in menu
//   <site-footer></site-footer>
//
// Load this file in <head> without `defer`, so the menu is there as the page draws.

const LAYOUT_BRAND = "Mitesh Sir's Study Circle";
const LAYOUT_LOGO = `<img src="logo-280.webp" alt="${LAYOUT_BRAND}">`;

const LAYOUT_LINKS = [
    { href: 'index',        label: 'Home',         icon: 'ri-home-line' },
    { href: 'about',        label: 'About',        icon: 'ri-user-3-line' },
    { href: 'testimonials', label: 'Testimonials', icon: 'ri-star-line' },
    { href: 'results',      label: 'Results',      icon: 'ri-bar-chart-line' },
    { href: 'login',        label: 'Login',        icon: 'ri-login-box-line' },
];

function siteHeaderHtml(active) {
    const topLinks = LAYOUT_LINKS.map(l =>
        `<li><a href="${l.href}" class="navbar__link${l.href === active ? ' navbar__link--active' : ''}">${l.label}</a></li>`
    ).join('\n');
    const sideLinks = LAYOUT_LINKS.map(l =>
        `<a href="${l.href}" class="dash-sidebar__item${l.href === active ? ' dash-sidebar__item--active' : ''}"><i class="${l.icon}" aria-hidden="true"></i> ${l.label}</a>`
    ).join('\n');

    return `
    <nav class="navbar" aria-label="Main navigation">
        <div class="navbar__container" style="padding: 0 2rem;">
            <button class="navbar__toggle" aria-label="Toggle navigation" aria-expanded="false">☰</button>
            <a href="index" class="navbar__logo">${LAYOUT_LOGO}<span>${LAYOUT_BRAND}</span></a>
            <ul class="navbar__links" style="background:none;border:none;padding:0;gap:0.25rem;">
                ${topLinks}
            </ul>
        </div>
    </nav>
    <aside class="dash-sidebar dash-sidebar--floating" id="dashSidebar">
        <div class="dash-sidebar__top">
            <a href="index">${LAYOUT_LOGO}<span class="dash-sidebar__brand">${LAYOUT_BRAND}</span></a>
        </div>
        <nav class="dash-sidebar__nav">
            ${sideLinks}
        </nav>
    </aside>
    <div class="dash-sidebar-backdrop" id="sidebarBackdrop"></div>`;
}

const SITE_FOOTER_HTML = `
    <footer class="footer">
        <div class="container">
            <div class="footer__grid">
                <div class="footer__col">
                    <h4>Mitesh Sir's Study Circle</h4>
                    <p class="footer__desc">
                        ISC Accountancy coaching in Mumbai by Mitesh Bhatt — former HoD at Jamnabai Narsee School, CISCE External Examiner since 2013, and mentor to 5,000+ students.
                    </p>
                </div>
                <div class="footer__col">
                    <h4>Quick Links</h4>
                    <ul class="footer__links">
                        <li><a href="index">Home</a></li>
                        <li><a href="about">About Mitesh Sir</a></li>
                        <li><a href="results">Results</a></li>
                        <li><a href="testimonials">Testimonials</a></li>
                        <li><a href="login">Login Portal</a></li>
                    </ul>
                </div>
                <div class="footer__col">
                    <h4>Contact Us</h4>
                    <ul class="footer__links">
                        <li><a href="tel:+919619562656">+91 96195 62656</a></li>
                        <li><a href="mailto:Miteshsirsstudycircle@gmail.com">Miteshsirsstudycircle@gmail.com</a></li>
                        <li>
                            <address>Mumbai, Maharashtra</address>
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    </footer>`;

// Each tag is replaced by its HTML, so sticky positioning and page layout
// behave as if the markup were written in the page itself.
function replaceWithHtml(el, html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    el.replaceWith(template.content);
}

customElements.define('site-header', class extends HTMLElement {
    connectedCallback() { replaceWithHtml(this, siteHeaderHtml(this.getAttribute('active'))); }
});
customElements.define('site-footer', class extends HTMLElement {
    connectedCallback() { replaceWithHtml(this, SITE_FOOTER_HTML); }
});
