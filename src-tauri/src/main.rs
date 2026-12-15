// Release builds must be a GUI app. Without this, Windows opens a console
// (often in Windows Terminal) titled QUICK PRICE, and that empty black window
// is all the user sees because the overlay itself starts hidden.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    quick_price_lib::run()
}
