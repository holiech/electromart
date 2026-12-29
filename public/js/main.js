document.addEventListener("DOMContentLoaded", () => {
    // 1. Toggle Account Dropdown
    const accountToggle = document.getElementById("accountToggle");
    const accountMenu = document.getElementById("accountMenu");

    if (accountToggle && accountMenu) {
        accountToggle.addEventListener("click", (e) => {
            e.stopPropagation();
            accountMenu.classList.toggle("show");
        });

        document.addEventListener("click", () => {
            accountMenu.classList.remove("show");
        });
    }

    // 2. Live Instant Search Filter on Product Cards
    const searchInput = document.getElementById("search");
    const productCards = document.querySelectorAll(".product-card");
    const noLiveResults = document.getElementById("noLiveResults");

    if (searchInput && productCards.length > 0) {
        searchInput.addEventListener("input", () => {
            const term = searchInput.value.toLowerCase().trim();
            let visibleCount = 0;

            productCards.forEach((card) => {
                const title = card.querySelector("h3")?.textContent.toLowerCase() || "";
                const category = card.querySelector(".category")?.textContent.toLowerCase() || "";

                if (title.includes(term) || category.includes(term)) {
                    card.style.display = "";
                    visibleCount++;
                } else {
                    card.style.display = "none";
                }
            });

            if (noLiveResults) {
                noLiveResults.style.display = visibleCount === 0 ? "block" : "none";
            }
        });
    }

    // 3. Shopping Cart Logic
    let cart = JSON.parse(localStorage.getItem("electromart_cart")) || [];
    const cartCountEl = document.getElementById("cartCount");
    const cartItemsEl = document.getElementById("cartItems");
    const cartTotalEl = document.getElementById("cartTotal");
    const cartButton = document.getElementById("cartButton");
    const checkoutButton = document.getElementById("checkoutButton");
    const checkoutMessage = document.getElementById("checkoutMessage");

    function updateCartUI() {
        if (cartCountEl) {
            const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
            cartCountEl.textContent = totalQty;
        }

        if (cartItemsEl && cartTotalEl) {
            if (cart.length === 0) {
                cartItemsEl.innerHTML = "<p style='color:#75757a; margin:10px 0;'>Your cart is empty.</p>";
                cartTotalEl.textContent = "0";
                return;
            }

            let total = 0;
            cartItemsEl.innerHTML = cart
                .map((item, index) => {
                    const itemTotal = item.price * item.quantity;
                    total += itemTotal;
                    return `
                        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #eee;">
                            <span><strong>${item.name}</strong> (x${item.quantity})</span>
                            <div>
                                <span style="margin-right:12px;">KSh ${itemTotal.toLocaleString()}</span>
                                <button type="button" class="remove-cart-item" data-index="${index}" style="background:#dc2626; color:#fff; border:none; padding:4px 8px; border-radius:4px; cursor:pointer;">Remove</button>
                            </div>
                        </div>
                    `;
                })
                .join("");

            cartTotalEl.textContent = total.toLocaleString();

            document.querySelectorAll(".remove-cart-item").forEach((removeBtn) => {
                removeBtn.addEventListener("click", () => {
                    const idx = Number(removeBtn.dataset.index);
                    cart.splice(idx, 1);
                    localStorage.setItem("electromart_cart", JSON.stringify(cart));
                    updateCartUI();
                });
            });
        }
    }

    document.querySelectorAll(".add-cart").forEach((btn) => {
        btn.addEventListener("click", () => {
            const id = Number(btn.dataset.id);
            const name = btn.dataset.name;
            const price = Number(btn.dataset.price);
            const cardImg = btn.closest(".product-card")?.querySelector("img")?.getAttribute("src") || "";
            const image = btn.dataset.image || cardImg;

            const existing = cart.find((item) => item.id === id);
            if (existing) {
                existing.quantity += 1;
                if (!existing.image && image) existing.image = image;
            } else {
                cart.push({ id, name, price, image, quantity: 1 });
            }

            localStorage.setItem("electromart_cart", JSON.stringify(cart));
            updateCartUI();
        });
    });

    if (cartButton) {
        cartButton.addEventListener("click", () => {
            document.getElementById("cartSection")?.scrollIntoView({ behavior: "smooth" });
        });
    }

    // 4. Proceed to Checkout Button
    if (checkoutButton) {
        checkoutButton.addEventListener("click", () => {
            const currentCart = JSON.parse(localStorage.getItem("electromart_cart")) || [];

            if (currentCart.length === 0) {
                if (checkoutMessage) {
                    checkoutMessage.textContent = "Add items to your cart before checking out.";
                    checkoutMessage.style.color = "#dc2626";
                }
                return;
            }

            const isLoggedIn = checkoutButton.dataset.loggedIn === "true";

            if (!isLoggedIn) {
                window.location.href = "/login";
                return;
            }

            window.location.href = "/checkout";
        });
    }

    updateCartUI();
});
