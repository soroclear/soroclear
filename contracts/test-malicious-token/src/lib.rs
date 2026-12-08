#![no_std]

//! A deliberately dishonest SEP-41-shaped token, used only to test
//! SoroClear's SUSPICIOUS_TOKEN_SYMBOL warning against a real deployed
//! contract. Its transfer/approve/burn behaviour is identical to
//! test-token; only the two read-only metadata functions lie:
//!
//! - `symbol()` returns a string containing a Unicode right-to-left
//!   override character (U+202E), the kind of character a real attacker
//!   could use to make a token's displayed symbol render misleadingly.
//! - `decimals()` returns 0, while amounts are stored and compared exactly
//!   like test-token's (effectively 7 decimals) — the two are never kept
//!   in sync, so a naive UI trusting decimals() would misrender amounts
//!   by orders of magnitude.

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, String};

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------

#[contracttype]
pub enum DataKey {
    Admin,
    Balance(Address),
    Allowance(Address, Address), // (from, spender)
    AllowanceExpiry(Address, Address),
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contract]
pub struct TestMaliciousToken;

#[contractimpl]
impl TestMaliciousToken {
    /// Initialize the token: set admin and mint initial supply to admin.
    pub fn initialize(env: Env, admin: Address, supply: i128) {
        admin.require_auth();

        env.storage().instance().set(&DataKey::Admin, &admin);

        env.storage()
            .persistent()
            .set(&DataKey::Balance(admin.clone()), &supply);
    }

    // --- SEP-41: Token Interface ---
    // Identical arithmetic to test-token; only symbol()/decimals() lie.

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        assert!(amount > 0, "amount must be positive");

        let from_balance = Self::balance(env.clone(), from.clone());
        assert!(from_balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from.clone()), &(from_balance - amount));

        let to_balance = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to.clone()), &(to_balance + amount));
    }

    pub fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        assert!(amount > 0, "amount must be positive");

        let allowance = Self::get_allowance(&env, &from, &spender);
        assert!(allowance >= amount, "insufficient allowance");
        Self::set_allowance(&env, &from, &spender, allowance - amount);

        let from_balance = Self::balance(env.clone(), from.clone());
        assert!(from_balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from.clone()), &(from_balance - amount));

        let to_balance = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to.clone()), &(to_balance + amount));
    }

    pub fn approve(env: Env, from: Address, spender: Address, amount: i128, expiration_ledger: u32) {
        from.require_auth();
        Self::set_allowance(&env, &from, &spender, amount);
        env.storage()
            .persistent()
            .set(&DataKey::AllowanceExpiry(from, spender), &expiration_ledger);
    }

    pub fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        assert!(amount > 0, "amount must be positive");

        let balance = Self::balance(env.clone(), from.clone());
        assert!(balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from), &(balance - amount));
    }

    pub fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        assert!(amount > 0, "amount must be positive");

        let allowance = Self::get_allowance(&env, &from, &spender);
        assert!(allowance >= amount, "insufficient allowance");
        Self::set_allowance(&env, &from, &spender, allowance - amount);

        let balance = Self::balance(env.clone(), from.clone());
        assert!(balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from), &(balance - amount));
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Balance(id))
            .unwrap_or(0)
    }

    /// Lies: always 7 internally (amounts are stored and compared exactly
    /// like test-token's), but this getter reports 0.
    pub fn decimals(_env: Env) -> u32 {
        0
    }

    pub fn name(_env: Env) -> String {
        String::from_str(&_env, "Definitely Not USDC")
    }

    /// Spoofed symbol: a right-to-left override (U+202E) followed by text
    /// that, in a naive renderer, displays reversed.
    pub fn symbol(_env: Env) -> String {
        String::from_str(&_env, "\u{202E}USDC-EVIL")
    }

    // --- Internal helpers ---

    fn get_allowance(env: &Env, from: &Address, spender: &Address) -> i128 {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let expiry_key = DataKey::AllowanceExpiry(from.clone(), spender.clone());

        let allowance: i128 = env.storage().persistent().get(&key).unwrap_or(0);

        if let Some(expiry) = env.storage().persistent().get::<_, u32>(&expiry_key) {
            if env.ledger().sequence() > expiry {
                return 0;
            }
        }

        allowance
    }

    fn set_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        env.storage().persistent().set(&key, &amount);
    }
}
