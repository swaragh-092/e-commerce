$(document).ready(function () {
    var C = window.OrbiCatalog;
    var ENQUIRY_API_URL = API_URL + "enquiries";
    var enquiryEnabled = true;
    C.getFeatures().then(function (features) {
        enquiryEnabled = features.enquiry !== false;
        if (!enquiryEnabled) $('<style>').text('.add-enquiry-list, .product-enquiry-quantity, .open-enquiry-popup, .move-to-cart-btn, #move-all-to-cart-btn, #cart-enquiry-btn, a[href*="enquiry-list.html"] { display: none !important; }').appendTo('head');
    }).catch(function () { /* Keep the page usable when feature settings cannot be refreshed. */ });

    /* ========================================================
       NEWSLETTER / FUTURE PRODUCTS API CONFIGURATION
       Endpoint: POST /api/newsletter/subscribe
       ======================================================== */
    var NEWSLETTER_API_URL = (typeof API_URL !== 'undefined' ? API_URL : "https://ad.orbiseeds.com/api/").replace(/\/+$/, '') + "/newsletter/subscribe";

    function subscribeNewsletter(subscriberData) {
        var email = typeof subscriberData === 'string' ? subscriberData.trim() : (subscriberData && subscriberData.email ? subscriberData.email.trim() : '');
        if (!email) {
            return Promise.resolve();
        }

        var payload = {
            email: email,
            source: (subscriberData && subscriberData.source) ? subscriberData.source : "orbi-enquiry"
        };

        return fetch(NEWSLETTER_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload)
        }).then(C.readResponse);
    }

    window.subscribeNewsletter = subscribeNewsletter;

    function customAlert(title, text, type, timer) {
        var icon = type === 'success' ? 'OK' : (type === 'error' ? '!' : 'i');
        var color = type === 'success' ? 'var(--color-success)' : (type === 'error' ? 'var(--color-danger)' : 'var(--color-primary)');
        var toastKey = [type || '', title || '', text || ''].join('|');
        var safeToastKey = C.escape(toastKey);
        var html = `
        <div class="custom-toast" data-toast-key="${safeToastKey}" style="border-left: 4px solid ${color};">
            <div class="custom-toast-icon" style="background:${color};color:${type === 'success' || type === 'error' ? 'var(--color-white)' : 'var(--color-ink)'};">${icon}</div>
            <div class="custom-toast-content"><strong>${C.escape(title)}</strong> ${C.escape(text)}</div>
            ${!timer ? `<button class="custom-toast-btn" style="color:${color};">OK</button>` : ''}
        </div>`;

        var $container = $('.custom-toast-container');
        if ($container.length === 0) {
            $('body').append('<div class="custom-toast-container"></div>');
            $container = $('.custom-toast-container');
        }

        if (type === 'error') {
            $container.find('.custom-toast').remove();
        } else if ($container.find('.custom-toast').filter(function () { return this.getAttribute('data-toast-key') === toastKey; }).length > 0) {
            return { then: function (callback) { if (typeof callback === 'function') callback(); } };
        }

        var $toast = $(html);
        $container.append($toast);
        setTimeout(function () { $toast.addClass('show'); }, 10);

        function close() {
            $toast.removeClass('show');
            setTimeout(function () { $toast.remove(); }, 300);
        }

        if (timer) setTimeout(close, timer);
        else $toast.find('.custom-toast-btn').on('click', close);

        return {
            then: function (callback) {
                if (timer) setTimeout(callback, timer);
                else $toast.find('.custom-toast-btn').on('click', callback);
            }
        };
    }

    window.customAlert = customAlert;

    function customConfirm(title, text, confirmText, callback) {
        var html = `
        <div class="custom-confirm-overlay">
            <div class="custom-confirm-box">
                <h3>${C.escape(title)}</h3>
                <p>${C.escape(text)}</p>
                <div class="custom-confirm-actions">
                    <button class="custom-confirm-cancel">Cancel</button>
                    <button class="custom-confirm-ok">${C.escape(confirmText)}</button>
                </div>
            </div>
        </div>`;
        $('body').append(html);
        var $overlay = $('.custom-confirm-overlay').last();
        setTimeout(function () { $overlay.addClass('show'); }, 10);

        function close() {
            $overlay.removeClass('show');
            setTimeout(function () { $overlay.remove(); }, 300);
        }

        $overlay.find('.custom-confirm-cancel').on('click', close);
        $overlay.find('.custom-confirm-ok').on('click', function () { close(); if (callback) callback(); });
    }

    function getCart() { return C.getCart(); }
    function saveCart(cart) { C.saveCart(cart); }
    function updateHeaderCounter() { $('#header-enquiry-count').text(getCart().length); }
    function syncCartIndicators() {
        updateHeaderCounter();
        C.syncEnquiryButtons();
    }
    window.addEventListener('orbi:cart-change', syncCartIndicators);
    window.addEventListener('storage', function (event) {
        if (event.key === 'enquiryCart' || event.key === null) { syncCartIndicators(); renderCart(); }
    });
    window.addEventListener('pageshow', function (event) {
        if (event.persisted) { syncCartIndicators(); renderCart(); }
    });

    $(document).on('click', '.add-enquiry-list', function (e) {
        e.preventDefault();
        if (!enquiryEnabled) return;
        try {
            var line = C.actionLine(this);
            if (!line.id) return;
            var hadFocus = document.activeElement === this;
            if (C.addToCart(line, { incrementExisting: false })) {
                if (hadFocus) this.parentElement.querySelector('[data-enquiry-step="1"]')?.focus();
                customAlert('Added!', line.name + (line.variantLabel ? ' (' + line.variantLabel + ')' : '') + ' has been added to your enquiry list.', 'success', 2000);
            } else {
                syncCartIndicators();
            }
        } catch (error) { customAlert('Enquiry list', error.message, 'error', 2500); }
    });

    $(document).on('click', '.product-enquiry-quantity [data-enquiry-step]', function () {
        if (!enquiryEnabled || this.disabled) return;
        var addButton = this.closest('.product-enquiry-actions').querySelector('.add-enquiry-list');
        try {
            var key = C.key(C.actionLine(addButton));
            var cart = getCart();
            var index = cart.findIndex(function (item) { return C.key(item) === key; });
            if (index === -1) { syncCartIndicators(); return; }

            var quantity = cart[index].quantity + Number(this.dataset.enquiryStep);
            var hadFocus = document.activeElement === this;
            if (quantity === 0) cart.splice(index, 1);
            else if (C.quantity(quantity) !== null) cart[index].quantity = quantity;
            else return;
            saveCart(cart);
            if (quantity === 0 && hadFocus) addButton.focus();
        } catch (error) { customAlert('Enquiry list', error.message, 'error', 2500); }
    });

    function renderCart() {
        var $container = $('#dynamic-cart-container');
        if (!$container.length) return;
        $('.cart-wrapper h1').show();
        var cart = getCart();
        $container.empty();
        $container.siblings('.cart-buttons').toggle(!!cart.length);
        if (!cart.length) {
            $container.html(
                '<section class="enquiry-empty-state" aria-labelledby="enquiry-empty-title">' +
                '<div class="enquiry-empty-icon" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg></div>' +
                '<h2 id="enquiry-empty-title">Your enquiry list is empty</h2>' +
                '<p>Explore our seed varieties and add the products you are interested in to your enquiry list. Then return here to send your enquiry to our team.</p>' +
                '<div class="enquiry-empty-actions">' +
                '<a class="enquiry-empty-primary" href="product.html">Browse Products</a>' +
                '<a class="enquiry-empty-secondary" href="index.html">Back to Home</a>' +
                '</div>' +
                '</section>'
            );
            return;
        }
        cart.forEach(function (item) {
            var esc = C.escape, url = esc(C.productUrl(item));
            var $row = $('<div class="cart-inner">').attr('data-key', C.key(item));
            $row.html('<button type="button" class="close-btn remove-item" aria-label="Remove from enquiry list">&times;</button>' +
                '<div class="cart-image"><a href="' + url + '"><img src="' + esc(C.imageUrl(item.image)) + '" alt="' + esc(C.imageAlt({ alt: item.imageAlt }, item.name)) + '"></a></div>' +
                '<div class="cart-content"><h2><a href="' + url + '">' + esc(item.name) + '</a></h2>' +
                (item.variantLabel ? '<p class="cart-variant">' + esc(item.variantLabel) + '</p>' : '') +
                (item.sku ? '<p class="cart-variant">SKU: ' + esc(item.sku) + '</p>' : '') +
                (item.unit ? '<p class="cart-unit">Unit: ' + esc(item.unit) + '</p>' : '') +
                '<div class="cart-bottom"><div class="quantity"><button type="button" class="qty-btn minus" aria-label="Decrease quantity"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M5 12h14"/></svg></button>' +
                '<input type="number" class="qty-input" min="1" max="99999" step="1" value="' + item.quantity + '" aria-label="Quantity for ' + esc(item.name + ' ' + (item.variantLabel || '')) + '">' +
                '<button type="button" class="qty-btn plus" aria-label="Increase quantity"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M5 12h14M12 5v14"/></svg></button></div></div></div>');
            $row.find('img').attr('title', item.imageTitle || null).on('error', function () {
                this.removeAttribute('title');
                if (this.getAttribute('src') !== 'images/orbi-seeds-logo.png') this.src = 'images/orbi-seeds-logo.png';
            });
            $container.append($row);
        });
    }

    syncCartIndicators();
    renderCart();

    $(document).on('click', '.qty-btn', function (e) {
        e.preventDefault();
        var $btn = $(this);
        var $parent = $btn.closest('.quantity');
        var $input = $parent.find('.qty-input');
        var id = $btn.closest('.cart-inner').attr('data-key');
        var cart = getCart();
        var item = cart.find(function (i) { return C.key(i) === id; });
        if (!item) return;

        var currentVal = C.quantity($input.val()) || item.quantity || 1;
        if ($btn.hasClass('plus')) currentVal = Math.min(99999, currentVal + 1);
        else if ($btn.hasClass('minus') && currentVal > 1) currentVal -= 1;

        item.quantity = currentVal;
        $input.val(currentVal);
        saveCart(cart);
        updateHeaderCounter();
    });

    $(document).on('input', '.qty-input', function () {
        var $input = $(this);
        var id = $input.closest('.cart-inner').attr('data-key');
        var val = C.quantity($input.val());
        var cart = getCart();
        var item = cart.find(function (i) { return C.key(i) === id; });
        if (!item) return;

        if (val !== null) {
            item.quantity = val;
            saveCart(cart);
            updateHeaderCounter();
        }
    });

    $(document).on('change blur', '.qty-input', function () {
        var $input = $(this);
        var id = $input.closest('.cart-inner').attr('data-key');
        var val = C.quantity($input.val());
        var cart = getCart();
        var item = cart.find(function (i) { return C.key(i) === id; });
        if (!item) return;

        if (val === null) {
            val = item.quantity;
            $input.val(val);
        }
        item.quantity = val;
        saveCart(cart);
        updateHeaderCounter();
    });

    $(document).on('keydown', '.qty-input', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            $(this).blur();
        }
    });

    $(document).on('click', '.remove-item', function (e) {
        e.preventDefault();
        var id = $(this).closest('.cart-inner').attr('data-key');
        var cart = getCart().filter(function (i) { return C.key(i) !== id; });
        saveCart(cart);
        renderCart();
    });

    $(document).on('click', '#clear-cart-btn', function (e) {
        e.preventDefault();
        customConfirm('Are you sure?', 'This will clear all items from your enquiry list.', 'Yes, clear it!', function () {
            saveCart([]);
            renderCart();
            customAlert('Cleared!', 'Your enquiry list has been cleared.', 'success', 1500);
        });
    });

    function closePopup() {
        $('.enquiry-popup-wrapper').removeClass('active');
        $('body').css('overflow', '');
    }

    $(document).on('click', '.open-enquiry-popup, #cart-enquiry-btn', function (e) {
        e.preventDefault();
        if (!enquiryEnabled) return;
        var isCartBtn = $(this).attr('id') === 'cart-enquiry-btn';
        var line = null;
        if (!isCartBtn) {
            try { line = C.actionLine(this); }
            catch (error) { customAlert('Choose options', error.message, 'info', 2500); return; }
        }
        var productName = line ? line.name + (line.variantLabel ? ' — ' + line.variantLabel : '') : '';
        var productId = line && line.id || '';

        var $popup = $('.enquiry-popup-wrapper');
        var $form = $popup.find('form');
        if (!$form.length) return;
        $form[0].reset();
        $form.data('line', line).data('cart-mode', isCartBtn);
        $form.removeAttr('data-product-id');
        $form.find('.form-group').show();
        $form.find('input[name="txtProduct"], input[name="txtQuantity"]').prop('required', true);
        var $productInput = $form.find('input[name="txtProduct"]');
        $productInput.val('');
        $form.find('input[name="txtQuantity"]').attr({ min: 1, max: 99999, step: 1 }).val(1);
        $form.find('textarea[name="txtMessage"]').attr('maxlength', 2000);

        if (isCartBtn) {
            var cart = getCart();
            if (!cart.length) {
                customAlert('Empty List', 'Your enquiry list is empty. Add some products first!', 'info');
                return;
            }
            $form.find('input[name="txtProduct"], input[name="txtQuantity"]').closest('.form-group').hide();
            $form.find('input[name="txtProduct"], input[name="txtQuantity"]').prop('required', false);
            $form.find('textarea[name="txtMessage"]').attr('placeholder', 'Please share the final quote and delivery timeline.').val('');
            $form.find('#newsletter-checkbox-group').show();
        } else if (productName) {
            if (productId) $form.attr('data-product-id', productId);
            $productInput.val(productName);
            $form.find('textarea[name="txtMessage"]').attr('placeholder', 'Write Your Message').val('');
            $form.find('#newsletter-checkbox-group').show();
        } else {
            $form.find('textarea[name="txtMessage"]').attr('placeholder', 'Write Your Message').val('');
            $form.find('#newsletter-checkbox-group').show();
        }

        $popup.addClass('active');
        $('body').css('overflow', 'hidden');
    });

    $(document).on('keydown', function (event) { if (event.key === 'Escape') closePopup(); });

    $(document).on('click', '.close-enquiry-popup, .enquiry-overlay', function (e) {
        e.preventDefault();
        closePopup();
    });

    function sendEnquiry(payload) {
        return fetch(ENQUIRY_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(C.readResponse);
    }

    $(document).on('submit', '.enquiry-form', function (e) {
        e.preventDefault();
        var $form = $(this);
        var $submitBtn = $form.find('button[type="submit"]').first();
        if ($submitBtn.prop('disabled')) return false;

        var name = $form.find('input[name="txtName"]').val().trim();
        var phone = $form.find('input[name="txtPhone"]').val().trim();
        var email = $form.find('input[name="txtEmail"]').val().trim();
        var message = $form.find('textarea[name="txtMessage"]').val().trim();
        var isCartEnquiry = $form.data('cart-mode') === true;
        if (!message) message = 'Please share product details, the final quote and delivery timeline.';
        var quantity = $form.find('input[name="txtQuantity"]').val();
        var orbis = $form.find('input[name="orbis"]').val().trim();
        var selectedProductId = $form.attr('data-product-id') || '';
        var isNewsletterChecked = $form.find('input[name="chkNewsletter"]').is(':checked');

        var emailReg = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
        var phoneReg = /^\d{10,12}$/;
        function showError(msg) { customAlert('Validation', msg, 'error', 2200); }

        if (!name) return showError('Please enter your name.'), false;
        if (name.length < 2 || name.length > 255) return showError('Name must be between 2 and 255 characters.'), false;
        if (message.length > 2000) return showError('Message must be 2000 characters or fewer.'), false;
        if (!phone) return showError('Please enter your phone number.'), false;
        if (!phoneReg.test(phone)) return showError('Invalid contact number. Please enter 10 to 12 digits.'), false;
        if (!email) return showError('Please enter your email address.'), false;
        if (!emailReg.test(email)) return showError('Invalid email address format.'), false;
        if (orbis) return showError('Bot detected. Please try again.'), false;

        if (!isCartEnquiry) {
            if (!selectedProductId) return showError('Please open enquiry from a product so productId can be sent.'), false;
            if (!C.quantity(quantity)) return showError('Please enter a valid quantity.'), false;
        }

        var payload = { name: name, email: email, phone: phone, message: message };
        if (isCartEnquiry) {
            var cart = getCart();
            if (!cart.length) return showError('Your enquiry list is empty. Add products first.'), false;
            if (cart.length > 100) return showError('Please submit up to 100 items per enquiry.'), false;
        } else {
            payload.productId = selectedProductId;
            payload.quantity = C.quantity(quantity);
            payload.variantId = ($form.data('line') || {}).variantId || null;
        }

        var originalBtnText = $submitBtn.text();
        $submitBtn.prop('disabled', true).attr('aria-busy', 'true').text('Submitting...');

        var submittedLines = isCartEnquiry ? getCart() : [Object.assign({}, $form.data('line'), { quantity: C.quantity(quantity) })];
        var enquiryItems = [];
        C.resolveLines(submittedLines).then(function (resolved) {
            enquiryItems = resolved.map(function (item) {
                var summary = { name: item.name, quantity: item.quantity };
                if (item.variantLabel) summary.variant = item.variantLabel;
                if (item.sku) summary.sku = item.sku;
                if (item.unit) summary.unit = item.unit;
                return summary;
            });
            if (isCartEnquiry) payload.cartItems = resolved.map(function (item) {
                return { product: { id: item.id }, variant: item.variantId ? { id: item.variantId } : null, quantity: item.quantity };
            });
            return sendEnquiry(payload);
        }).then(async function () {
            var params = new URLSearchParams({ name: name, phone: phone, email: email, message: message });
            params.set('items', JSON.stringify(enquiryItems));
            if (isCartEnquiry) {
                var remaining = getCart().map(function (item) {
                    var sent = submittedLines.find(function (line) { return C.key(line) === C.key(item); });
                    return Object.assign({}, item, { quantity: item.quantity - (sent ? sent.quantity : 0) });
                }).filter(function (item) { return item.quantity > 0; });
                try { saveCart(remaining); }
                catch (error) { params.set('listUpdate', 'failed'); }
            }
            // Finish the optional request before navigation so it is not cancelled on unload.
            if (isNewsletterChecked) {
                try {
                    await subscribeNewsletter({ email: email, source: 'orbi-enquiry' });
                    params.set('newsletter', 'subscribed');
                } catch (error) { params.set('newsletter', 'failed'); }
            }
            $form[0].reset();
            $form.removeAttr('data-product-id');
            closePopup();
            window.location.assign('thank-you.html?' + params.toString());
        }).catch(function (error) {
            customAlert('Submission Failed', (error && error.message) ? error.message : 'Failed to submit enquiry.', 'error');
        }).finally(function () {
            $submitBtn.prop('disabled', false).removeAttr('aria-busy').text(originalBtnText);
        });

        return false;
    });

    /* ========================================================
       STANDALONE NEWSLETTER FORM HANDLER
       ======================================================== */
    $(document).on('submit', '#newsletter-form, .newsletter-form, [data-newsletter-form]', function (e) {
        e.preventDefault();
        var $form = $(this);
        var $submitBtn = $form.find('button[type="submit"], input[type="submit"]');
        var email = ($form.find('input[type="email"], input[name="email"], input[name="txtEmail"]').val() || '').trim();
        var emailReg = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

        if (!email) {
            customAlert('Validation', 'Please enter your email address.', 'error', 2200);
            return;
        }
        if (!emailReg.test(email)) {
            customAlert('Validation', 'Please enter a valid email address.', 'error', 2200);
            return;
        }

        var originalText = $submitBtn.text();
        $submitBtn.prop('disabled', true).text('Subscribing...');

        subscribeNewsletter({ email: email, source: 'orbi-enquiry' }).then(function (res) {
            var msg = (res && (res.message || res.msg)) || 'Thank you for subscribing to our newsletter!';
            customAlert('Subscribed', msg, 'success', 2500);
            $form[0].reset();
        }).catch(function () {
            customAlert('Subscription Failed', 'Could not subscribe at this time. Please try again.', 'error');
        }).finally(function () {
            $submitBtn.prop('disabled', false).text(originalText);
        });
    });
});
