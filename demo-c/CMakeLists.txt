cmake_minimum_required(VERSION 3.15)
project(callweave_demo C)
add_executable(callweave_demo src/main.c src/diamond.c src/long_chain.c src/wide.c src/cases.c src/routes.c)
target_compile_features(callweave_demo PRIVATE c_std_99)
